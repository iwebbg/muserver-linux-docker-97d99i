import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID, createHash } from "node:crypto";
import { Characters } from "../src/characters.ts";
import { Sessions } from "../../authserver/src/sessions.ts";
import { readItemCatalog } from "../src/items/catalog.ts";
import { ordinaryDeathPenalty } from "../src/death-penalty.ts";
import { experienceThreshold, storedExperience } from "../src/experience.ts";
import { auditItemLocations } from "../src/items/audit.ts";
import { worldFixture } from "../../gameserver/tests/world-fixture.ts";
const hash = (b: Buffer) => createHash("sha256").update(b).digest("hex");
async function setup() {
  const f = await worldFixture(),
    store = new Characters(f.db, await readItemCatalog("")),
    sessions = new Sessions(f.db, f.secret),
    owner = randomUUID(),
    connection = randomUUID(),
    login = await sessions.login({
      account: "Audio",
      password: "TestPass",
      owner,
      connection,
      ip: "127.0.0.1",
      server: "Lethal",
    });
  if (login.result !== 1) throw Error("login failed");
  const lease = { account: "Audio", owner, connection, token: login.token };
  await store.create({ ...lease, name: "DeathK", classCode: 16 });
  const bytes = Buffer.alloc(760, 255);
  Buffer.from([224, 0, 2, 0, 0, 0, 42, 0, 17, 29]).copy(bytes, 20);
  Buffer.from([192, 0, 2, 0, 0, 0, 0, 128, 3, 7]).copy(bytes, 120);
  await f
    .db("Character")
    .where("Name", "DeathK")
    .update({ Inventory: bytes, Life: 5, cLevel: 151, Experience: experienceThreshold(151), Money: 12345, PkLevel: 4 });
  await f
    .db("warehouse")
    .insert({ AccountID: "Audio", Items: Buffer.alloc(1200, 255), DbVersion: 1, MultiVault: 1, Money: 23456, pw: 0 });
  const selected = await store.select({ ...lease, name: "DeathK" }),
    claim = await store.groundClaim({ owner }),
    request = {
      ...lease,
      name: "DeathK",
      epoch: selected.epoch,
      request: randomUUID(),
      revision: 0,
      damage: 10000,
      life: 5,
      wear: 2,
      inventoryHash: hash(bytes),
      death: {
        map: 0,
        x: 182,
        y: 128,
        worldRevision: claim.revision,
        allowed: true,
        warehouseMoney: 23456 as number | null,
        draws: [0, 2],
      },
    };
  return {
    ...f,
    store,
    request,
    row: () => f.db("Character").where("Name", "DeathK").first(),
    warehouse: () => f.db("warehouse").where("AccountID", "Audio").first(),
    receipt: () => f.db.withSchema("mu_runtime").table("session_leases").where("account_id", "Audio").first(),
  };
}
test(
  "lethal preparation is read-only; HP/armor/EXP/carried/loaded-vault Zen/ground/index/receipt commit and roll back together",
  { timeout: 30000 },
  async () => {
    const f = await setup();
    try {
      const request = f.request,
        before = await f.row(),
        warehouse = await f.warehouse(),
        receipt = await f.receipt(),
        serials = await f.db.withSchema("mu_runtime").table("item_serials").orderBy("serial"),
        preview = await f.store.prepareDeath({ ...request, death: { ...request.death, draws: [] } });
      assert.equal(preview.revision, 0);
      assert.equal(preview.worldRevision, 0);
      assert.equal(Buffer.from(preview.Inventory, "hex")[22], 1);
      assert.deepEqual(preview.droppable, [2, 12]);
      assert.deepEqual(await f.row(), before);
      assert.deepEqual(await f.warehouse(), warehouse);
      assert.deepEqual(await f.receipt(), receipt);
      const post = (body: unknown) =>
        fetch(f.dataUrl + "/characters/received-damage", {
          method: "POST",
          headers: { authorization: "Bearer " + f.secret, "content-type": "application/json" },
          body: JSON.stringify(body),
        });
      for (const bad of [
        { death: undefined },
        { death: { ...request.death, draws: [0, 2, 3] } },
        { death: { ...request.death, draws: [] } },
        { death: { ...request.death, draws: [32768] } },
        { death: { ...request.death, map: 11 } },
      ])
        assert.equal((await post({ ...request, ...bad })).status, 400);
      for (const bad of [{ worldRevision: 1 }, { warehouseMoney: 23455 }])
        await assert.rejects(f.store.receivedDamage({ ...request, death: { ...request.death, ...bad } }), {
          status: 409,
        });
      await f.db.raw(
        "CREATE FUNCTION public.reject_lethal() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'injected lethal failure'; END; $$",
      );
      for (const sql of [
        'CREATE TRIGGER reject_lethal AFTER UPDATE OF "Life" ON "Character" FOR EACH ROW EXECUTE FUNCTION public.reject_lethal()',
        'CREATE TRIGGER reject_lethal AFTER UPDATE OF "Money" ON warehouse FOR EACH ROW EXECUTE FUNCTION public.reject_lethal()',
      ]) {
        await f.db.raw(sql);
        await assert.rejects(f.store.receivedDamage(request), { code: "P0001" });
        assert.deepEqual(await f.row(), before);
        assert.deepEqual(await f.warehouse(), warehouse);
        assert.deepEqual(await f.receipt(), receipt);
        assert.equal((await f.db.withSchema("mu_runtime").table("ground_items")).length, 0);
        assert.equal((await auditItemLocations(f.db)).ok, true);
        await f.db.raw(
          sql.includes('ON "Character"')
            ? 'DROP TRIGGER reject_lethal ON "Character"'
            : "DROP TRIGGER reject_lethal ON warehouse",
        );
      }
      const responses = await Promise.all(Array.from({ length: 6 }, () => f.store.receivedDamage(request))),
        result = responses[0]!;
      for (const r of responses) assert.deepEqual(r, result);
      const expected = ordinaryDeathPenalty(before, 23456),
        after = await f.row(),
        ground = await f.db.withSchema("mu_runtime").table("ground_items").first();
      assert.equal(after.Life, 0);
      assert.equal(after.Money, expected.Money);
      assert.equal(after.Experience, storedExperience(expected.Experience));
      assert.equal((await f.warehouse()).Money, expected.WarehouseMoney);
      assert.equal(result.revision, 1);
      assert.equal(result.death.slot, 2);
      assert.equal(result.death.worldRevision, 1);
      assert.equal(ground.item[2], 1);
      assert.deepEqual(ground.item.subarray(3), before.Inventory.subarray(23, 30));
      assert.ok(after.Inventory.subarray(20, 30).every((n: number) => n === 255));
      assert.equal((await auditItemLocations(f.db)).ok, true);
      assert.deepEqual(await f.db.withSchema("mu_runtime").table("item_serials").orderBy("serial"), serials);
      for (const edit of [{ Experience: after.Experience + 1 }, { Money: after.Money + 1 }]) {
        await f.db("Character").where("Name", "DeathK").update(edit);
        await assert.rejects(f.store.receivedDamage(request), { status: 409 });
        await f.db("Character").where("Name", "DeathK").update({ Experience: after.Experience, Money: after.Money });
      }
      await f
        .db("warehouse")
        .where("AccountID", "Audio")
        .update({ Money: expected.WarehouseMoney + 1 });
      await assert.rejects(f.store.receivedDamage(request), { status: 409 });
    } finally {
      await f.close();
    }
  },
);
test(
  "different lethal UUIDs race once; unopened vault stays intact and level200 does not lose Zen",
  { timeout: 30000 },
  async () => {
    const f = await setup();
    try {
      await f
        .db("Character")
        .where("Name", "DeathK")
        .update({ cLevel: 200, Experience: experienceThreshold(200) });
      const request = { ...f.request, death: { ...f.request.death, warehouseMoney: null, draws: [1] } },
        before = await f.row(),
        race = await Promise.allSettled([
          f.store.receivedDamage(request),
          f.store.receivedDamage({ ...request, request: randomUUID() }),
        ]);
      assert.equal(race.filter((r) => r.status === "fulfilled").length, 1);
      assert.equal(race.filter((r) => r.status === "rejected").length, 1);
      const after = await f.row();
      assert.equal(after.Life, 0);
      assert.equal(after.Inventory[22], 1);
      assert.equal(after.Money, before.Money);
      assert.equal((await f.warehouse()).Money, 23456);
      assert.equal((await f.db.withSchema("mu_runtime").table("ground_items")).length, 0);
      assert.equal((await auditItemLocations(f.db)).ok, true);
    } finally {
      await f.close();
    }
  },
);
test(
  "full ground and blocked/drop-disabled context consume the source retry sequence but preserve the item",
  { timeout: 30000 },
  async () => {
    for (const full of [true, false]) {
      const f = await setup();
      try {
        if (full) {
          const now = Date.now();
          await f.db
            .withSchema("mu_runtime")
            .table("ground_items")
            .insert(
              Array.from({ length: 300 }, (_, slot) => ({
                ground_id: randomUUID(),
                map_id: 0,
                slot,
                x: 182,
                y: 128,
                item: Buffer.from([192, 0, 1, 0, 0, 0, 0, 128, 0, 0]),
                created_account: "Audio",
                loot_until: new Date(now),
                expires_at: new Date(now + 120000),
              })),
            );
        }
        const draws = [0, ...Array(24).fill(2), ...Array(64).fill(0)],
          result = await f.store.receivedDamage({ ...f.request, death: { ...f.request.death, allowed: full, draws } });
        assert.equal(result.ok, true);
        assert.equal(result.death.slot, null);
        assert.equal(result.death.attempts.length, 88);
        assert.equal((await f.row()).Inventory[22], 1);
        assert.equal((await f.row()).Life, 0);
        assert.equal((await f.db.withSchema("mu_runtime").table("ground_items")).length, full ? 300 : 0);
      } finally {
        await f.close();
      }
    }
  },
);
test(
  "bag fallback retains post-hit armor and round-trips signed SQL EXP at the Linux400 extension",
  { timeout: 30000 },
  async () => {
    const f = await setup();
    try {
      await f
        .db("Character")
        .where("Name", "DeathK")
        .update({ cLevel: 400, PkLevel: 3, Experience: storedExperience(experienceThreshold(400)) });
      const before = await f.row(),
        request = { ...f.request, death: { ...f.request.death, draws: [0, 0] } },
        result = await f.store.receivedDamage(request),
        after = await f.row(),
        expected = ordinaryDeathPenalty(before, 23456),
        ground = await f.db.withSchema("mu_runtime").table("ground_items").first();
      assert.equal(result.death.slot, 12);
      assert.deepEqual(result.death.attempts, [12]);
      assert.equal(after.Inventory[22], 1);
      assert.deepEqual(ground.item, before.Inventory.subarray(120, 130));
      assert.equal(after.Experience, storedExperience(expected.Experience));
      assert.equal(result.death.Experience, expected.Experience);
      assert.equal((await auditItemLocations(f.db)).ok, true);
      await assert.rejects(f.store.receivedDamage({ ...request, death: { ...request.death, draws: [0, 1] } }), {
        status: 409,
      });
    } finally {
      await f.close();
    }
  },
);
test(
  "loaded legacy NULL warehouse money keeps the existing zero semantics without rewriting the row",
  { timeout: 30000 },
  async () => {
    const f = await setup();
    try {
      await f.db("warehouse").where("AccountID", "Audio").update({ Money: null });
      const request = { ...f.request, death: { ...f.request.death, warehouseMoney: 0, draws: [1] } },
        reply = await f.store.receivedDamage(request);
      assert.equal(reply.ok, true);
      assert.equal(reply.death.WarehouseMoney, 0);
      assert.equal((await f.warehouse()).Money, null);
      assert.deepEqual(await f.store.receivedDamage(request), reply);
    } finally {
      await f.close();
    }
  },
);
