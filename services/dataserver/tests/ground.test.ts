import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID, createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { readGroundSettings } from "../src/config/ground.ts";
import { dropGroundItem, pickupGroundItem } from "../src/items/ground.ts";
import { readItemCatalog } from "../src/items/catalog.ts";
import { auditItemLocations } from "../src/items/audit.ts";
import { Characters } from "../src/characters.ts";
import { Sessions } from "../../authserver/src/sessions.ts";
import { worldFixture } from "../../gameserver/tests/world-fixture.ts";
const hash = (b: Buffer) => createHash("sha256").update(b).digest("hex");
function apple(qty = 2) {
  const b = Buffer.alloc(760, 255);
  Buffer.from([192, 0, qty, 0, 0, 0, 0, 128, 17, 29]).copy(b, 120);
  return b;
}
test("LootingTime defaults3, is validated and forwarded only to DataServer", async () => {
  assert.equal(readGroundSettings().lootingTime, 3);
  assert.equal(readGroundSettings({ MU_LOOTING_TIME_SECONDS: "0" }).lootingTime, 0);
  for (const value of ["", " ", "-1", "3601", "1.5", "NaN"])
    assert.throws(() => readGroundSettings({ MU_LOOTING_TIME_SECONDS: value }));
  const compose = await readFile("compose.yaml", "utf8");
  assert.equal(compose.match(/MU_LOOTING_TIME_SECONDS:/g)?.length, 1);
  assert.match(compose, /MU_LOOTING_TIME_SECONDS: \$\{MU_LOOTING_TIME_SECONDS-3\}/);
});
test("ground item transfer preserves all10 bytes and first-fit inserts without potion/ammo merging", async () => {
  const catalog = await readItemCatalog(""),
    before = apple(),
    drop = dropGroundItem(before, catalog, 12);
  assert.equal(drop.Inventory, "ff".repeat(760));
  assert.equal(drop.item, before.subarray(120, 130).toString("hex"));
  assert.equal(drop.reserved, false);
  const pick = pickupGroundItem(before, catalog, Buffer.from(drop.item, "hex"));
  assert.equal(pick.slot, 13);
  assert.equal(Buffer.from(pick.Inventory, "hex")[122], 2);
  assert.equal(Buffer.from(pick.Inventory, "hex")[132], 2);
  const full = Buffer.alloc(760, 255);
  for (let i = 12; i < 76; i++) before.subarray(120, 130).copy(full, i * 10);
  assert.throws(() => pickupGroundItem(full, catalog, Buffer.from(drop.item, "hex")), /inventory_full/);
  for (const edit of [
    { at: 121, n: 8 },
    { at: 127, n: 129 },
    { at: 122, n: 0 },
  ]) {
    const b = Buffer.from(before);
    b[edit.at] = edit.n;
    assert.throws(() => dropGroundItem(b, catalog, 12));
  }
  const gear = Buffer.alloc(760, 255);
  Buffer.from([1, 0, 18, 0, 0, 1, 77, 0, 17, 29]).copy(gear, 120);
  assert.equal(dropGroundItem(gear, catalog, 12).reserved, true);
  gear[121] = 40;
  assert.throws(() => dropGroundItem(gear, catalog, 12));
});
test(
  "ground SQL transfer is atomic/replay-safe, serial-indexed, audited and fenced across world ownership changes",
  { timeout: 30000 },
  async () => {
    const f = await worldFixture({ groundSettings: readGroundSettings({ MU_LOOTING_TIME_SECONDS: "0" }) });
    try {
      const catalog = await readItemCatalog(""),
        store = new Characters(f.db, catalog),
        sessions = new Sessions(f.db, f.secret),
        owner = randomUUID();
      async function select(account: string, name: string, classCode: number) {
        const connection = randomUUID(),
          login = await sessions.login({
            account,
            password: "TestPass",
            owner,
            connection,
            ip: "127.0.0.1",
            server: "Ground",
          });
        if (login.result !== 1) throw Error("login failed");
        const lease = { account: login.account, owner, connection, token: login.token };
        await store.create({ ...lease, name, classCode });
        const selected = await store.select({ ...lease, name });
        return { ...lease, name, epoch: selected.epoch };
      }
      const a = await select("Audio", "DropKnight", 16),
        b = await select("Other", "PickMage", 0);
      await store.groundClaim({ owner });
      const row = (name: string) => f.db("Character").where("Name", name).first(),
        before = await row(a.name),
        serials = await f.db.withSchema("mu_runtime").table("item_serials").orderBy("serial"),
        request = {
          ...a,
          kind: "drop" as const,
          slot: 0,
          map: 0,
          x: 182,
          y: 128,
          request: randomUUID(),
          revision: 0,
          inventoryHash: hash(before.Inventory),
        },
        post = (body: unknown, auth = true) =>
          fetch(f.dataUrl + "/characters/ground-transfer", {
            method: "POST",
            headers: { ...(auth ? { authorization: "Bearer " + f.secret } : {}), "content-type": "application/json" },
            body: JSON.stringify(body),
          }),
        receipt = () => f.db.withSchema("mu_runtime").table("session_leases").where("account_id", "Audio").first(),
        old = await receipt();
      assert.equal((await post(request, false)).status, 401);
      for (const edit of [
        { slot: 76 },
        { x: 256 },
        { kind: "buy" },
        { revision: -1 },
        { request: "bad" },
        { inventoryHash: "bad" },
      ])
        assert.equal((await post({ ...request, ...edit })).status, 400);
      assert.equal((await post({ ...request, epoch: randomUUID() })).status, 403);
      assert.equal((await post({ ...request, inventoryHash: "00".repeat(32) })).status, 409);
      await f.db.raw(
        "CREATE FUNCTION public.reject_ground() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'injected ground failure'; END; $$",
      );
      await f.db.raw(
        'CREATE TRIGGER reject_ground AFTER UPDATE OF "Inventory" ON "Character" FOR EACH ROW EXECUTE FUNCTION public.reject_ground()',
      );
      await assert.rejects(store.groundTransfer(request), { code: "P0001" });
      assert.deepEqual(await row(a.name), before);
      assert.deepEqual(await receipt(), old);
      assert.equal((await f.db.withSchema("mu_runtime").table("ground_items")).length, 0);
      await f.db.raw('DROP TRIGGER reject_ground ON "Character"');
      const response = await post(request);
      assert.equal(response.status, 200);
      const dropped = await response.json();
      assert.equal(dropped.ok, true);
      assert.equal(dropped.revision, 1);
      assert.equal(dropped.ground.slot, 0);
      assert.equal(dropped.ground.item, before.Inventory.subarray(0, 10).toString("hex"));
      for (const replay of await Promise.all(Array.from({ length: 6 }, () => store.groundTransfer(request))))
        assert.deepEqual(replay, dropped);
      assert.equal((await auditItemLocations(f.db)).ok, true);
      const serial = before.Inventory.readUInt32BE(3),
        location = await f.db.withSchema("mu_runtime").table("item_locations").where("serial", serial).first();
      assert.equal(location.container, "ground");
      const beforeB = await row(b.name),
        picked = await store.groundTransfer({
          ...b,
          kind: "pickup",
          slot: 0,
          key: dropped.ground.key,
          map: 0,
          x: 182,
          y: 128,
          request: randomUUID(),
          revision: 0,
          inventoryHash: hash(beforeB.Inventory),
        });
      assert.equal(picked.ok, true);
      assert.equal(picked.slot, 12);
      assert.equal(picked.worldRevision, 2);
      assert.deepEqual(
        await store.groundTransfer(request),
        dropped,
        "a receipt proves an earlier transfer, not current ground availability",
      );
      assert.equal((await f.db.withSchema("mu_runtime").table("ground_items")).length, 0);
      const beforeB2 = await row(b.name),
        again = await store.groundTransfer({
          ...b,
          kind: "drop",
          slot: 12,
          map: 0,
          x: 182,
          y: 128,
          request: randomUUID(),
          revision: 1,
          inventoryHash: hash(beforeB2.Inventory),
        });
      assert.equal(again.ok, true);
      assert.equal(again.ground.slot, 1);
      const pickA = {
          ...a,
          kind: "pickup" as const,
          slot: 1,
          key: again.ground.key,
          map: 0,
          x: 182,
          y: 128,
          request: randomUUID(),
          revision: 1,
          inventoryHash: hash((await row(a.name)).Inventory),
        },
        pickB = {
          ...pickA,
          ...b,
          revision: 2,
          inventoryHash: hash((await row(b.name)).Inventory),
          request: randomUUID(),
        };
      const raced = await Promise.all([store.groundTransfer(pickA), store.groundTransfer(pickB)]);
      assert.equal(raced.filter((r) => r.ok).length, 1);
      assert.equal((await f.db.withSchema("mu_runtime").table("item_locations").where("serial", serial)).length, 1);
      assert.equal((await auditItemLocations(f.db)).ok, true);
      const winner = raced[0]!.ok ? a : b,
        result = raced.find((r) => r.ok)!,
        owned = await row(winner.name),
        last = await store.groundTransfer({
          ...winner,
          kind: "drop",
          slot: result.slot,
          map: 0,
          x: 182,
          y: 128,
          request: randomUUID(),
          revision: result.revision,
          inventoryHash: hash(owned.Inventory),
        });
      assert.equal(last.ok, true);
      const nextOwner = randomUUID(),
        claim = await store.groundClaim({ owner: nextOwner });
      assert.equal(claim.items.length, 1);
      assert.equal(claim.items[0]!.key, last.ground.key);
      await assert.rejects(store.groundExpire({ owner }), { status: 409 });
      await assert.rejects(store.groundSnapshot({ owner }), { status: 409 });
      await f.db
        .withSchema("mu_runtime")
        .table("ground_items")
        .update({ expires_at: new Date(Date.now() - 1000) });
      const expired = await store.groundExpire({ owner: nextOwner });
      assert.equal(expired.removed.length, 1);
      assert.equal((await f.db.withSchema("mu_runtime").table("item_locations").where("serial", serial)).length, 0);
      assert.deepEqual(await f.db.withSchema("mu_runtime").table("item_serials").orderBy("serial"), serials);
      assert.equal((await auditItemLocations(f.db)).ok, true);
    } finally {
      await f.close();
    }
  },
);
test(
  "300-slot ground capacity preserves refused inventory and pickup SQL failure rolls back both owners",
  { timeout: 30000 },
  async () => {
    const f = await worldFixture();
    try {
      const store = new Characters(f.db, await readItemCatalog("")),
        owner = randomUUID(),
        connection = randomUUID(),
        sessions = new Sessions(f.db, f.secret),
        login = await sessions.login({
          account: "Audio",
          password: "TestPass",
          owner,
          connection,
          ip: "127.0.0.1",
          server: "Ground",
        });
      assert.equal(login.result, 1);
      const lease = { account: "Audio", owner, connection, token: login.token };
      await store.create({ ...lease, name: "FullGround", classCode: 16 });
      const selected = await store.select({ ...lease, name: "FullGround" });
      await store.groundClaim({ owner });
      const row = () => f.db("Character").where("Name", "FullGround").first(),
        before = await row(),
        item = apple().subarray(120, 130),
        now = Date.now();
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
            item,
            created_account: "Audio",
            loot_until: new Date(now),
            expires_at: new Date(now + 120000),
          })),
        );
      const drop = {
          ...lease,
          name: "FullGround",
          epoch: selected.epoch,
          kind: "drop" as const,
          slot: 0,
          map: 0,
          x: 182,
          y: 128,
          request: randomUUID(),
          revision: 0,
          inventoryHash: hash(before.Inventory),
        },
        refused = await store.groundTransfer(drop);
      assert.equal(refused.ok, false);
      assert.equal(refused.reason, "ground_full");
      assert.equal(refused.revision, 0);
      assert.deepEqual((await row()).Inventory, before.Inventory);
      await f.db.withSchema("mu_runtime").table("ground_items").where("slot", 137).delete();
      const dropped = await store.groundTransfer({ ...drop, request: randomUUID() });
      assert.equal(dropped.ok, true);
      assert.equal(dropped.ground.slot, 137);
      const after = await row(),
        pickup = {
          ...drop,
          kind: "pickup" as const,
          slot: 137,
          key: dropped.ground.key,
          request: randomUUID(),
          revision: 1,
          inventoryHash: hash(after.Inventory),
        };
      await f.db.raw(
        "CREATE FUNCTION public.reject_pickup() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'injected pickup failure'; END; $$",
      );
      await f.db.raw(
        'CREATE TRIGGER reject_pickup AFTER UPDATE OF "Inventory" ON "Character" FOR EACH ROW EXECUTE FUNCTION public.reject_pickup()',
      );
      await assert.rejects(store.groundTransfer(pickup), { code: "P0001" });
      assert.deepEqual(await row(), after);
      assert.equal(
        (await f.db.withSchema("mu_runtime").table("ground_items").where("ground_id", dropped.ground.key)).length,
        1,
      );
      assert.equal((await auditItemLocations(f.db)).ok, true);
      await f.db.raw('DROP TRIGGER reject_pickup ON "Character"');
      const picked = await store.groundTransfer(pickup);
      assert.equal(picked.ok, true);
      assert.equal(picked.slot, 12);
      assert.equal((await auditItemLocations(f.db)).ok, true);
    } finally {
      await f.close();
    }
  },
);

test("ordinary bag orbs/jewelry/scrolls/event materials transfer without activating their effects; protected, quest and box paths refuse", async () => {
  const catalog = await readItemCatalog("");
  for (const id of [
    391, 398, 400, 403, 424, 425, 426, 428, 429, 430, 431, 432, 433, 434, 460, 465, 466, 467, 468, 469, 470, 480, 495,
  ]) {
    const bytes = Buffer.alloc(760, 255),
      item = Buffer.from([id & 255, 0, 2, 0, 0, 0, 0, id >= 256 ? 128 : 0, 17, 29]);
    item.copy(bytes, 120);
    const dropped = dropGroundItem(bytes, catalog, 12);
    assert.equal(dropped.item, item.toString("hex"), `drop${id}`);
    assert.equal(dropped.reserved, true);
    const picked = pickupGroundItem(Buffer.alloc(760, 255), catalog, item);
    assert.equal(picked.slot, 12);
    assert.equal(picked.Inventory, bytes.toString("hex"));
  }
  for (const id of [384, 390, 399, 416, 417, 418, 419, 435, 459, 461, 462, 464, 471, 472, 473, 474]) {
    const bytes = Buffer.alloc(760, 255);
    Buffer.from([id & 255, 0, 2, 0, 0, 0, 0, id >= 256 ? 128 : 0, 17, 29]).copy(bytes, 120);
    assert.throws(() => dropGroundItem(bytes, catalog, 12), Error, `protected/special${id}`);
  }
});
