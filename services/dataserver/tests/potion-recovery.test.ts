import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile, writeFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { randomUUID, createHash } from "node:crypto";
import { potionLife, recoverPotion, usePotion } from "../src/items/potion.ts";
import { potionLife as worldLife, recoverPotion as worldRecover } from "../../gameserver/src/potion.ts";
import { readItemCatalog } from "../src/items/catalog.ts";
import { Characters } from "../src/characters.ts";
import { Sessions } from "../../authserver/src/sessions.ts";
import { worldFixture } from "../../gameserver/tests/world-fixture.ts";
test(
  "HP dose and four recovery ticks match800 compiled source states bit-for-bit in both services",
  { timeout: 30000 },
  async () => {
    const temp = await mkdtemp(join(tmpdir(), "mu-life-potion-"));
    try {
      const root = "/home/zdev/Documents/GitHub/MU-0.97d-Full/Source/MuServer/gameserver/GameServer/Source/",
        use = (await readFile(root + "ProtocolUseItem.cpp", "utf8")).replace(/\r/g, ""),
        rest = (await readFile(root + "UserUseItem.cpp", "utf8")).replace(/\r/g, ""),
        a = use.indexOf("int tLife = citem->m_Value"),
        b = use.indexOf("//gObj[aIndex].Life", a),
        c = rest.indexOf("if( lpObj->FillLife > 0.f )"),
        d = rest.indexOf("\n}", c);
      assert.ok(a > 0 && b > a && c > 0 && d > c);
      const binary = join(temp, "recovery"),
        cpp = binary + ".cpp";
      await writeFile(
        cpp,
        `#include <iostream>\n#include <cstring>\n#include <cstdint>\n#define MAKE_ITEMNUM(a,b) ((a)*32+(b))\nusing WORD=uint16_t;struct Obj{int Level,m_Index=0;float Life,MaxLife,AddLife=0,FillLife=0,FillLifeMax=0;}gObj[1];struct Item{int m_Value,m_Type;}item;int aIndex=0;Item*citem=&item;int sent=0;void GCReFillSend(int,WORD,int,int){sent++;}void tick(Obj*lpObj){${rest.slice(c, d)}}void bits(float f){uint32_t b;std::memcpy(&b,&f,4);std::cout<<b<<" ";}int main(){int n;std::cin>>n;while(n--){std::cin>>gObj[0].Life>>gObj[0].MaxLife>>gObj[0].Level>>item.m_Type>>item.m_Value;${use.slice(a, b)}bits(gObj[0].FillLifeMax);for(int i=0;i<4;i++){sent=0;tick(gObj);bits(gObj[0].Life);bits(gObj[0].FillLife);std::cout<<sent<<" ";}std::cout<<std::endl;}}`,
      );
      const build = spawnSync("g++", ["-std=c++17", "-O0", cpp, "-o", binary], { encoding: "utf8", timeout: 15000 });
      assert.equal(build.status, 0, build.stderr);
      const cases = Array.from({ length: 800 }, (_, i) => [
          1 + (i % 13) * 0.25,
          30.5 + (i % 90) * 7.5,
          (i % 400) + 1,
          448 + (i % 4),
          i % 7 === 0 ? 0 : 1 + (i % 30),
        ]),
        bits = (v: number) => {
          const b = Buffer.alloc(4);
          b.writeFloatLE(v);
          return b.readUInt32LE();
        },
        run = spawnSync(binary, [], {
          input: [cases.length, ...cases.map((c) => c.join(" "))].join("\n") + "\n",
          encoding: "utf8",
          timeout: 10000,
        });
      assert.equal(run.status, 0, run.stderr);
      const lines = run.stdout.trim().split("\n");
      assert.equal(lines.length, cases.length);
      cases.forEach((v, i) => {
        const [life, max, level, id, value] = v as [number, number, number, number, number],
          amount = potionLife(max, level, id, value);
        assert.equal(worldLife(max, level, id, value), amount);
        let current = life,
          fill = { maximum: amount, remaining: amount };
        const expected = [bits(amount)];
        for (let j = 0; j < 4; j++) {
          const changed = fill.remaining > 0;
          if (changed) {
            const step = recoverPotion(current, max, fill);
            assert.deepEqual(worldRecover(current, max, fill), step);
            current = step.Life;
            fill = { maximum: step.maximum, remaining: step.remaining };
          }
          expected.push(bits(current), bits(fill.remaining), Number(changed));
        }
        assert.equal(lines[i]!.trim(), expected.join(" "), v.join(" "));
      });
      assert.throws(() => recoverPotion(0, 60, { maximum: 10, remaining: 10 }), "Linux dead-life invariant");
    } finally {
      await rm(temp, { recursive: true, force: true });
    }
  },
);
test(
  "HP item commit creates a dose without healing; recovery API commits only HP, exact retries and shared revisions",
  { timeout: 30000 },
  async () => {
    const f = await worldFixture();
    try {
      const catalog = await readItemCatalog(""),
        store = new Characters(f.db, catalog),
        sessions = new Sessions(f.db, f.secret),
        owner = randomUUID(),
        connection = randomUUID(),
        login = await sessions.login({
          account: "Audio",
          password: "TestPass",
          owner,
          connection,
          ip: "127.0.0.1",
          server: "Recovery",
        });
      if (login.result !== 1) throw Error("login failed");
      const lease = { account: login.account, owner, connection, token: login.token };
      await store.create({ ...lease, name: "RedMage", classCode: 0 });
      const bytes = Buffer.alloc(760, 255);
      Buffer.from([192, 0, 2, 0, 0, 0, 0, 128, 17, 29]).copy(bytes, 120);
      await f.db("Character").where("Name", "RedMage").update({ Life: 10, Mana: 12, Inventory: bytes });
      const selected = await store.select({ ...lease, name: "RedMage" }),
        row = () => f.db("Character").where("Name", "RedMage").first(),
        hash = (b: Buffer) => createHash("sha256").update(b).digest("hex"),
        result = await store.usePotion({
          ...lease,
          name: "RedMage",
          epoch: selected.epoch,
          request: randomUUID(),
          revision: 0,
          slot: 12,
          life: 10,
          mana: 12,
          inventoryHash: hash(bytes),
        });
      assert.equal(result.ok, true);
      assert.equal(result.Life, 10);
      assert.equal(result.Mana, 12);
      assert.equal(result.fillLife, potionLife(60, 1, 448, catalog.definitions.get(448)!.value));
      const before = await row(),
        receipt = () => f.db.withSchema("mu_runtime").table("session_leases").where("account_id", "Audio").first(),
        old = await receipt(),
        fill = { maximum: result.fillLife!, remaining: result.fillLife! },
        request = {
          ...lease,
          name: "RedMage",
          epoch: selected.epoch,
          request: randomUUID(),
          revision: 1,
          life: 10,
          fill,
          inventoryHash: hash(before.Inventory),
        },
        url = f.dataUrl + "/characters/potion-recovery",
        post = (body: unknown, auth = true) =>
          fetch(url, {
            method: "POST",
            headers: { ...(auth ? { authorization: "Bearer " + f.secret } : {}), "content-type": "application/json" },
            body: JSON.stringify(body),
          });
      assert.equal((await post(request, false)).status, 401);
      for (const edit of [
        { life: 0 },
        { fill: null },
        { fill: { maximum: 0, remaining: 1 } },
        { fill: { maximum: 10, remaining: -1 } },
        { fill: { maximum: 10, remaining: 0.1 } },
        { inventoryHash: "bad" },
        { revision: -1 },
        { request: "bad" },
      ])
        assert.equal((await post({ ...request, ...edit })).status, 400);
      assert.equal((await post({ ...request, epoch: randomUUID() })).status, 403);
      assert.equal((await post({ ...request, life: 11 })).status, 409);
      await f.db.raw(
        "CREATE FUNCTION public.reject_recovery() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'injected recovery failure'; END; $$",
      );
      await f.db.raw(
        'CREATE TRIGGER reject_recovery AFTER UPDATE OF "Life" ON "Character" FOR EACH ROW EXECUTE FUNCTION public.reject_recovery()',
      );
      await assert.rejects(store.recoverPotion(request), { code: "P0001" });
      assert.deepEqual(await row(), before);
      assert.deepEqual(await receipt(), old);
      await f.db.raw('DROP TRIGGER reject_recovery ON "Character"');
      // Any accidental Inventory/Mana write on a heal is an error.
      await f.db.raw(
        'CREATE TRIGGER reject_recovery BEFORE UPDATE OF "Inventory", "Mana" ON "Character" FOR EACH ROW EXECUTE FUNCTION public.reject_recovery()',
      );
      const response = await post(request);
      assert.equal(response.status, 200);
      const step = await response.json(),
        expected = recoverPotion(10, 60, fill);
      assert.equal(step.Life, expected.Life);
      assert.equal(step.remaining, expected.remaining);
      assert.equal(step.revision, 2);
      for (const replay of await Promise.all(Array.from({ length: 5 }, () => store.recoverPotion(request))))
        assert.deepEqual(replay, step);
      await assert.rejects(store.recoverPotion({ ...request, fill: { ...fill, remaining: fill.remaining - 1 } }), {
        status: 409,
      });
      const raced = await Promise.allSettled([
        store.recoverPotion({
          ...request,
          request: randomUUID(),
          revision: 2,
          life: step.Life,
          fill: { maximum: step.maximum, remaining: step.remaining },
        }),
        store.recoverPotion({
          ...request,
          request: randomUUID(),
          revision: 2,
          life: step.Life,
          fill: { maximum: step.maximum, remaining: step.remaining },
        }),
      ]);
      assert.equal(raced.filter((r) => r.status === "fulfilled").length, 1);
      const after = await row();
      assert.deepEqual(after.Inventory, before.Inventory);
      assert.equal(after.Mana, 12);
      assert.equal(after.Money, before.Money);
      await f.db.raw('DROP TRIGGER reject_recovery ON "Character"');
      for (const id of [448, 449, 450, 451]) {
        const sample = Buffer.from(bytes);
        sample[120] = id & 255;
        assert.equal(usePotion(sample, before, catalog, 12).ok, true);
      }
    } finally {
      await f.close();
    }
  },
);
