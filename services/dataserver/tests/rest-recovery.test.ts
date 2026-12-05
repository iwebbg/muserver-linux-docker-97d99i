import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile, writeFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { randomUUID, createHash } from "node:crypto";
import { restVitals } from "../src/rest-recovery.ts";
import { restVitals as worldVitals } from "../../gameserver/src/rest-recovery.ts";
import { Characters } from "../src/characters.ts";
import { readItemCatalog } from "../src/items/catalog.ts";
import { Sessions } from "../../authserver/src/sessions.ts";
import { worldFixture } from "../../gameserver/tests/world-fixture.ts";
test(
  "ordinary resting HP/MP matches800 compiled source states, including float bits and full-resource packets",
  { timeout: 30000 },
  async () => {
    const temp = await mkdtemp(join(tmpdir(), "mu-rest-"));
    try {
      const source = (
          await readFile(
            "/home/zdev/Documents/GitHub/MU-0.97d-Full/Source/MuServer/gameserver/GameServer/Source/UserUseItem.cpp",
            "utf8",
          )
        ).replace(/\r/g, ""),
        a = source.indexOf("void gObjRestPotionFill(LPOBJECTSTRUCT lpObj)\n{"),
        b = source.indexOf("\n}", a) + 2;
      assert.ok(a > 0 && b > a);
      const binary = join(temp, "rest"),
        cpp = binary + ".cpp";
      await writeFile(
        cpp,
        `#include <iostream>\n#include <cstring>\n#include <cstdint>\n#define TRUE 1\n#define EQUIPMENT_RING_RIGHT 0\n#define EQUIPMENT_RING_LEFT 1\n#define EQUIPMENT_AMULET 2\n#define EQUIPMENT_WING 3\n#define AT_LIFE_REGENERATION 0\nusing WORD=uint16_t;using BYTE=uint8_t;struct Item{int m_Option3=0,m_Special[3]={};float m_Durability=0;int IsItem(){return 0;}};struct Obj{int m_Rest=1,m_LifeFillCount=4,m_Index=0,BP=9;float Life,MaxLife,Mana,MaxMana,AddLife=0,AddMana=0,FillLife=0,FillLifeMax=0;Item pInventory[4];};using LPOBJECTSTRUCT=Obj*;int hp=0,mp=0;void GCReFillSend(int,WORD,int,int){hp++;}void GCManaSend(int,short,int,int,WORD){mp++;}${source.slice(a, b)}void bits(float f){uint32_t b;std::memcpy(&b,&f,4);std::cout<<b<<" ";}int main(){int n;std::cin>>n;while(n--){Obj o;std::cin>>o.Life>>o.MaxLife>>o.Mana>>o.MaxMana;hp=mp=0;gObjRestPotionFill(&o);bits(o.Life);bits(o.Mana);std::cout<<hp<<" "<<mp<<" "<<o.m_LifeFillCount<<std::endl;}}`,
      );
      const build = spawnSync("g++", ["-std=c++17", "-O0", cpp, "-o", binary], { encoding: "utf8", timeout: 15000 });
      assert.equal(build.status, 0, build.stderr);
      const cases = Array.from({ length: 800 }, (_, i) => ({
        Life: 1 + (i % 17) * 2.25,
        MaxLife: 30.5 + (i % 29) * 7.5,
        Mana: i % 3 === 0 ? 60 : ((i * 97) % 600) * 0.125,
        MaxMana: i % 3 === 0 ? 60 : 30.5 + (i % 31) * 2.5,
      }));
      const run = spawnSync(binary, [], {
        input: [cases.length, ...cases.map((h) => [h.Life, h.MaxLife, h.Mana, h.MaxMana].join(" "))].join("\n") + "\n",
        encoding: "utf8",
        timeout: 10000,
      });
      assert.equal(run.status, 0, run.stderr);
      const bits = (v: number) => {
          const b = Buffer.alloc(4);
          b.writeFloatLE(v);
          return b.readUInt32LE();
        },
        lines = run.stdout.trim().split("\n");
      assert.equal(lines.length, cases.length);
      cases.forEach((h, i) => {
        const step = restVitals(h);
        assert.deepEqual(worldVitals(h), step);
        assert.equal(lines[i], [bits(step.Life), bits(step.Mana), 1, 1, 0].join(" "));
      });
      assert.throws(() => restVitals({ Life: 0, MaxLife: 60, Mana: 12, MaxMana: 60 }));
    } finally {
      await rm(temp, { recursive: true, force: true });
    }
  },
);
test(
  "rest API atomically persists HP and MP only, replays once and protects shared revisions/selected epochs",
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
          server: "Rest",
        });
      if (login.result !== 1) throw Error("login failed");
      const lease = { account: login.account, owner, connection, token: login.token };
      await store.create({ ...lease, name: "RestMage", classCode: 0 });
      await f.db("Character").where("Name", "RestMage").update({ Life: 10, Mana: 12, Money: 123 });
      const selected = await store.select({ ...lease, name: "RestMage" }),
        row = () => f.db("Character").where("Name", "RestMage").first(),
        receipt = () => f.db.withSchema("mu_runtime").table("session_leases").where("account_id", "Audio").first(),
        before = await row(),
        old = await receipt(),
        request = {
          ...lease,
          name: "RestMage",
          epoch: selected.epoch,
          request: randomUUID(),
          revision: 0,
          life: 10,
          mana: 12,
          inventoryHash: createHash("sha256").update(before.Inventory).digest("hex"),
        },
        url = f.dataUrl + "/characters/rest-recovery",
        post = (body: unknown, auth = true) =>
          fetch(url, {
            method: "POST",
            headers: { ...(auth ? { authorization: "Bearer " + f.secret } : {}), "content-type": "application/json" },
            body: JSON.stringify(body),
          });
      assert.equal((await post(request, false)).status, 401);
      for (const edit of [
        { life: 0 },
        { life: 0.1 },
        { mana: -1 },
        { mana: "12" },
        { inventoryHash: "bad" },
        { revision: -1 },
        { request: "bad" },
      ])
        assert.equal((await post({ ...request, ...edit })).status, 400);
      assert.equal((await post({ ...request, epoch: randomUUID() })).status, 403);
      for (const edit of [{ life: 11 }, { mana: 13 }, { inventoryHash: "00".repeat(32) }, { revision: 1 }])
        assert.equal((await post({ ...request, ...edit })).status, 409);
      await f.db.raw(
        "CREATE FUNCTION public.reject_rest() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'injected rest failure'; END; $$",
      );
      await f.db.raw(
        'CREATE TRIGGER reject_rest AFTER UPDATE OF "Mana" ON "Character" FOR EACH ROW EXECUTE FUNCTION public.reject_rest()',
      );
      await assert.rejects(store.restRecovery(request), { code: "P0001" });
      assert.deepEqual(await row(), before);
      assert.deepEqual(await receipt(), old);
      await f.db.raw('DROP TRIGGER reject_rest ON "Character"');
      await f.db.raw(
        'CREATE TRIGGER reject_rest BEFORE UPDATE OF "Inventory", "Money" ON "Character" FOR EACH ROW EXECUTE FUNCTION public.reject_rest()',
      );
      const response = await post(request);
      assert.equal(response.status, 200);
      const result = await response.json(),
        expected = restVitals(before);
      assert.equal(result.Life, expected.Life);
      assert.equal(result.Mana, expected.Mana);
      assert.equal(result.revision, 1);
      for (const replay of await Promise.all(Array.from({ length: 6 }, () => store.restRecovery(request))))
        assert.deepEqual(replay, result);
      await assert.rejects(store.regenerateMana({ ...request, ability: 0, safe: false }), { status: 409 });
      for (const edit of [{ life: 11 }, { request: randomUUID() }])
        await assert.rejects(store.restRecovery({ ...request, ...edit }), { status: 409 });
      const next = { ...request, request: randomUUID(), revision: 1, life: result.Life, mana: result.Mana },
        raced = await Promise.allSettled([
          store.restRecovery(next),
          store.restRecovery({ ...next, request: randomUUID() }),
        ]);
      assert.equal(raced.filter((r) => r.status === "fulfilled").length, 1);
      const after = await row();
      assert.deepEqual(after.Inventory, before.Inventory);
      assert.equal(after.Money, 123);
      assert.equal(after.MaxLife, before.MaxLife);
      assert.equal(after.MaxMana, before.MaxMana);
    } finally {
      await f.close();
    }
  },
);
