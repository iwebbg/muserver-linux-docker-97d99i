import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { randomUUID, createHash } from "node:crypto";
import { potionMana, usePotion } from "../src/items/potion.ts";
import { potionMana as worldMana } from "../../gameserver/src/potion.ts";
import { readItemCatalog } from "../src/items/catalog.ts";
import { worldFixture } from "../../gameserver/tests/world-fixture.ts";
import { Characters } from "../src/characters.ts";
import { Sessions } from "../../authserver/src/sessions.ts";
function inventory(definition = 452, quantity = 2) {
  const b = Buffer.alloc(760, 255);
  Buffer.from([definition & 255, 0, quantity, 0, 0, 0, 0, 128, 17, 29]).copy(b, 120);
  return b;
}
test(
  "both service mana potion formulas match600 compiled source states and strict max-minus-one float boundary",
  { timeout: 30000 },
  async () => {
    const temp = await mkdtemp(join(tmpdir(), "mu-potion-"));
    try {
      const source = (
          await readFile(
            "/home/zdev/Documents/GitHub/MU-0.97d-Full/Source/MuServer/gameserver/GameServer/Source/ProtocolUseItem.cpp",
            "utf8",
          )
        ).replace(/\r/g, ""),
        start = source.indexOf("int tMana = citem->m_Value"),
        end = source.indexOf("GCManaSend", start);
      assert.ok(start > 0 && end > start);
      const binary = join(temp, "potion"),
        cpp = binary + ".cpp";
      await writeFile(
        cpp,
        `#include <iostream>\n#include <cstring>\n#include <cstdint>\n#define MAKE_ITEMNUM(a,b) ((a)*32+(b))\nstruct Obj{int Level;float Mana,MaxMana,AddMana=0;}gObj[1];struct Item{int m_Value,m_Type;}item;int aIndex=0;Item*citem=&item;int main(){int n;std::cin>>n;while(n--){std::cin>>gObj[0].Mana>>gObj[0].MaxMana>>gObj[0].Level>>item.m_Type>>item.m_Value;${source.slice(start, end)}uint32_t bits;std::memcpy(&bits,&gObj[0].Mana,4);std::cout<<bits<<std::endl;}}`,
      );
      const build = spawnSync("g++", ["-std=c++17", "-O0", cpp, "-o", binary], { encoding: "utf8", timeout: 15000 });
      assert.equal(build.status, 0, build.stderr);
      const cases: number[][] = [];
      for (let i = 0; i < 600; i++)
        cases.push([
          (i % 9) * 3.125,
          (i % 7) * 7.5 + 30.5,
          (i % 400) + 1,
          452 + (i % 3),
          i % 4 === 0 ? 0 : ((i % 3) + 1) * 10,
        ]);
      cases.push([24.5, 31.5, 400, 452, 0], [24.75, 31.5, 400, 452, 0], [31.5, 31.5, 400, 452, 0]);
      const run = spawnSync(binary, [], {
        input: [cases.length, ...cases.map((c) => c.join(" "))].join("\n") + "\n",
        encoding: "utf8",
        timeout: 10000,
      });
      assert.equal(run.status, 0, run.stderr);
      const lines = run.stdout.trim().split("\n");
      assert.equal(lines.length, cases.length);
      cases.forEach((c, i) => {
        const args = c as [number, number, number, number, number],
          mana = potionMana(...args),
          bits = Buffer.alloc(4);
        assert.equal(worldMana(...args), mana);
        bits.writeFloatLE(mana);
        assert.equal(Number(lines[i]), bits.readUInt32LE(), c.join(" "));
      });
      assert.equal(potionMana(24.5, 31.5, 400, 452, 0), 30.5);
      assert.equal(potionMana(24.75, 31.5, 400, 452, 0), 31.5);
      for (const args of [
        [0, 60, 1, 451, 10],
        [0, 60, 1, 452, 2147483647],
        [0, 2147483647, 1, 452, 10],
      ])
        assert.throws(() => potionMana(...(args as [number, number, number, number, number])));
    } finally {
      await rm(temp, { recursive: true, force: true });
    }
  },
);
test("potion consumption preserves opaque bytes/serials and refuses unsupported or corrupt items", async () => {
  const catalog = await readItemCatalog(""),
    hero = { Class: 0, Life: 10, Mana: 10, MaxMana: 60, MaxLife: 60, cLevel: 1 };
  for (const id of [452, 453, 454]) {
    const b = inventory(id, 20),
      expected = Buffer.from(b);
    expected[122] = 19;
    const result = usePotion(b, hero, catalog, 12);
    assert.equal(result.ok, true);
    assert.equal(result.Mana, 60);
    assert.equal(result.Life, 10);
    assert.equal(result.Inventory, expected.toString("hex"));
    assert.equal(b[122], 20);
    assert.equal(usePotion(inventory(id, 1), hero, catalog, 12).Inventory, "ff".repeat(760));
  }
  for (const b of [inventory(447), inventory(455), inventory(452, 0), inventory(511)])
    assert.equal(usePotion(b, hero, catalog, 12).ok, false);
  for (const offset of [121, 127]) {
    const b = inventory();
    b[offset] = b[offset]! | 1;
    assert.equal(usePotion(b, hero, catalog, 12).ok, false);
  }
  const unresolved = inventory();
  Buffer.from([133, 0, 1, 0, 0, 0, 1, 128, 0, 0]).copy(unresolved, 200);
  assert.equal(usePotion(unresolved, hero, catalog, 12).ok, false);
  assert.equal(usePotion(inventory(), { ...hero, Life: 0 }, catalog, 12).ok, false);
  assert.equal(
    usePotion(inventory(), { ...hero, Mana: 60 }, catalog, 12).ok,
    true,
    "full mana still consumes source potion",
  );
});
test(
  "authenticated potion API atomically commits MP and quantity once, fences changes/races and rolls back all receipt state",
  { timeout: 30000 },
  async () => {
    const f = await worldFixture();
    try {
      const store = new Characters(f.db, await readItemCatalog("")),
        sessions = new Sessions(f.db, f.secret),
        owner = randomUUID(),
        connection = randomUUID(),
        login = await sessions.login({
          account: "Audio",
          password: "TestPass",
          owner,
          connection,
          ip: "127.0.0.1",
          server: "Potion",
        });
      if (login.result !== 1) throw Error("login failed");
      const lease = { account: login.account, owner, connection, token: login.token };
      await store.create({ ...lease, name: "BlueMage", classCode: 0 });
      await f
        .db("Character")
        .where("Name", "BlueMage")
        .update({ Life: 10, Mana: 10, Inventory: inventory(), Money: 123 });
      const selected = await store.select({ ...lease, name: "BlueMage" }),
        row = () => f.db("Character").where("Name", "BlueMage").first(),
        receipt = () => f.db.withSchema("mu_runtime").table("session_leases").where("account_id", "Audio").first(),
        before = await row(),
        serials = await f.db.withSchema("mu_runtime").table("item_serials").orderBy("serial"),
        request = {
          ...lease,
          name: "BlueMage",
          epoch: selected.epoch,
          request: randomUUID(),
          revision: 0,
          slot: 12,
          life: 10,
          mana: 10,
          inventoryHash: createHash("sha256").update(before.Inventory).digest("hex"),
        },
        url = f.dataUrl + "/characters/use-potion",
        post = (body: unknown, auth = true) =>
          fetch(url, {
            method: "POST",
            headers: { ...(auth ? { authorization: "Bearer " + f.secret } : {}), "content-type": "application/json" },
            body: JSON.stringify(body),
          });
      assert.equal((await post(request, false)).status, 401);
      for (const edit of [
        { slot: 11 },
        { slot: 76 },
        { slot: 1.5 },
        { life: -1 },
        { mana: "10" },
        { inventoryHash: "bad" },
        { request: "bad" },
        { revision: -1 },
      ])
        assert.equal((await post({ ...request, ...edit })).status, 400);
      assert.equal((await post({ ...request, epoch: randomUUID() })).status, 403);
      for (const edit of [{ life: 11 }, { mana: 11 }, { inventoryHash: "00".repeat(32) }, { revision: 1 }])
        assert.equal((await post({ ...request, ...edit })).status, 409);
      const oldReceipt = await receipt();
      await f.db.raw(
        "CREATE FUNCTION public.reject_potion() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'injected potion failure'; END; $$",
      );
      await f.db.raw(
        'CREATE TRIGGER reject_potion AFTER UPDATE OF "Inventory" ON "Character" FOR EACH ROW EXECUTE FUNCTION public.reject_potion()',
      );
      await assert.rejects(store.usePotion(request), { code: "P0001" });
      assert.deepEqual(await row(), before);
      assert.deepEqual(await receipt(), oldReceipt);
      await f.db.raw('DROP TRIGGER reject_potion ON "Character"');
      const response = await post(request);
      assert.equal(response.status, 200);
      const result = await response.json();
      assert.equal(result.ok, true);
      assert.equal(result.Mana, 60);
      assert.equal(result.revision, 1);
      for (const replay of await Promise.all(Array.from({ length: 6 }, () => store.usePotion(request))))
        assert.deepEqual(replay, result);
      for (const edit of [{ slot: 13 }, { request: randomUUID() }])
        await assert.rejects(store.usePotion({ ...request, ...edit }), { status: 409 });
      const next = {
        ...request,
        request: randomUUID(),
        revision: 1,
        mana: 60,
        inventoryHash: createHash("sha256").update(Buffer.from(result.Inventory, "hex")).digest("hex"),
      };
      const raced = await Promise.allSettled([
        store.usePotion(next),
        store.usePotion({ ...next, request: randomUUID() }),
      ]);
      assert.equal(raced.filter((r) => r.status === "fulfilled").length, 1);
      const after = await row();
      assert.equal(after.Life, 10);
      assert.equal(after.Mana, 60);
      assert.equal(after.Money, 123);
      assert.equal(after.Inventory.toString("hex"), "ff".repeat(760));
      const refused = await store.usePotion({
        ...next,
        request: randomUUID(),
        revision: 2,
        inventoryHash: createHash("sha256").update(after.Inventory).digest("hex"),
      });
      assert.equal(refused.ok, false);
      assert.equal(refused.revision, 2);
      assert.deepEqual(await row(), after);
      await assert.rejects(
        store.regenerateMana({ ...request, ability: 0, safe: false }),
        { status: 409 },
        "cross-operation UUID reuse must not replay",
      );
      assert.deepEqual(await f.db.withSchema("mu_runtime").table("item_serials").orderBy("serial"), serials);
    } finally {
      await f.close();
    }
  },
);
