import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { Characters } from "../src/characters.ts";
import { Sessions } from "../../authserver/src/sessions.ts";
import { readItemCatalog } from "../src/items/catalog.ts";
import { readSkillDefinitions } from "../src/skills/definitions.ts";
import { scrollFingerprint } from "../src/skills/learning.ts";
import { auditItemLocations } from "../src/items/audit.ts";
import { worldFixture } from "../../gameserver/tests/world-fixture.ts";
const hash = (b: Buffer) => createHash("sha256").update(b).digest("hex");
function inventory(definition = 483) {
  const b = Buffer.alloc(760, 255);
  Buffer.from([definition & 255, 0, 0, 0, 0, 0x24, 0x36, 128, 17, 29]).copy(b, 120);
  return b;
}
async function setup() {
  const f = await worldFixture(),
    catalog = await readItemCatalog(""),
    skills = await readSkillDefinitions(),
    store = new Characters(
      f.db,
      catalog,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      skills,
    ),
    sessions = new Sessions(f.db, f.secret),
    owner = randomUUID(),
    connection = randomUUID(),
    login = await sessions.login({
      account: "Audio",
      password: "TestPass",
      owner,
      connection,
      ip: "127.0.0.1",
      server: "Learn",
    });
  if (login.result !== 1) throw Error("login failed");
  const lease = { account: login.account, owner, connection, token: login.token };
  await store.create({ ...lease, name: "ScrollHero", classCode: 0 });
  const selected = await store.select({ ...lease, name: "ScrollHero" });
  await f.db("Character").where("Name", "ScrollHero").update({ Inventory: inventory(), Energy: 104 });
  const row = () => f.db("Character").where("Name", "ScrollHero").first(),
    receipt = () => f.db.withSchema("mu_runtime").table("session_leases").where("account_id", "Audio").first();
  const request = async (definition = 483, revision = 0) => {
    const h = await row();
    return {
      ...lease,
      name: "ScrollHero",
      epoch: selected.epoch,
      request: randomUUID(),
      revision,
      slot: 12,
      definition,
      learningHash: scrollFingerprint(catalog.definitions.get(definition)!, skills.get(definition - 479)!),
      inventoryHash: hash(h.Inventory),
      magicHash: hash(h.MagicList),
    };
  };
  return { ...f, store, lease, catalog, skills, row, receipt, request };
}
test(
  "learn-scroll private API atomically commits both blobs and serial removal, rolls back late failure and replays one receipt",
  { timeout: 30000 },
  async () => {
    const f = await setup();
    try {
      const before = await f.row(),
        old = await f.receipt(),
        input = await f.request(),
        serials = () => f.db.withSchema("mu_runtime").table("item_serials").orderBy("serial"),
        reserved = await serials(),
        post = (body: unknown, auth = true) =>
          fetch(f.dataUrl + "/characters/learn-scroll", {
            method: "POST",
            headers: { ...(auth ? { authorization: "Bearer " + f.secret } : {}), "content-type": "application/json" },
            body: JSON.stringify(body),
          });
      assert.equal((await post(input, false)).status, 401);
      for (const patch of [
        { request: "bad" },
        { revision: -1 },
        { slot: 0 },
        { slot: 76 },
        { definition: 484 },
        { learningHash: "bad" },
        { magicHash: "bad" },
        { inventoryHash: "bad" },
      ])
        assert.equal((await post({ ...input, ...patch })).status, 400);
      for (const patch of [
        { learningHash: "00".repeat(32) },
        { magicHash: "00".repeat(32) },
        { inventoryHash: "00".repeat(32) },
        { revision: 1 },
      ])
        assert.equal((await post({ ...input, ...patch })).status, 409);
      assert.equal((await post({ ...input, epoch: randomUUID() })).status, 403);
      assert.equal((await post({ ...input, account: "Other" })).status, 403);
      await f.db.raw(
        "CREATE FUNCTION public.reject_scroll() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'injected scroll failure'; END; $$",
      );
      await f.db.raw(
        "CREATE TRIGGER reject_scroll AFTER UPDATE OF inventory_revision ON mu_runtime.session_leases FOR EACH ROW EXECUTE FUNCTION public.reject_scroll()",
      );
      await assert.rejects(f.store.learnScroll(input), { code: "P0001" });
      assert.deepEqual(await f.row(), before);
      assert.deepEqual(await f.receipt(), old);
      assert.equal((await auditItemLocations(f.db)).ok, true);
      await f.db.raw("DROP TRIGGER reject_scroll ON mu_runtime.session_leases");
      const replies = await Promise.all(Array.from({ length: 6 }, () => f.store.learnScroll(input))),
        reply = replies[0]!;
      for (const r of replies) assert.deepEqual(r, reply);
      assert.equal(reply.ok, true);
      assert.equal(reply.revision, 1);
      assert.equal(reply.skillSlot, 1);
      assert.equal(reply.skill, 4);
      const inv = Buffer.from(before.Inventory),
        magic = Buffer.from(before.MagicList);
      inv.fill(255, 120, 130);
      magic.set([4, 0, 0], 3);
      assert.deepEqual(await f.row(), { ...before, Inventory: inv, MagicList: magic });
      assert.deepEqual(await serials(), reserved);
      assert.equal((await auditItemLocations(f.db)).ok, true);
      assert.equal((await post({ ...input, slot: 13 })).status, 409, "same UUID cannot change payload");
      const cached = await post(input);
      assert.equal(cached.status, 200);
      assert.deepEqual(await cached.json(), reply);
      await f.db("Character").where("Name", "ScrollHero").update({ Inventory: inventory() });
      assert.equal((await post(input)).status, 409, "out-of-band inventory change invalidates replay");
    } finally {
      await f.close();
    }
  },
);
test(
  "learn-scroll serializes competing revisions; duplicate/class/energy/full-list refusals preserve scrolls and every resource",
  { timeout: 30000 },
  async () => {
    const f = await setup();
    try {
      const input = await f.request(),
        competing = await Promise.allSettled([
          f.store.learnScroll(input),
          f.store.learnScroll({ ...input, request: randomUUID() }),
        ]);
      assert.equal(competing.filter((r) => r.status === "fulfilled").length, 1);
      assert.equal((competing.find((r) => r.status === "rejected") as PromiseRejectedResult).reason.status, 409);
      // Fresh requests share the committed revision; refusals do not increment it.
      const initial = await f.row(),
        learned = Buffer.from(initial.MagicList);
      const cases = [
        { MagicList: learned, Class: 0, Energy: 104, reason: "already_learned" },
        { MagicList: Buffer.alloc(60, 0), Class: 0, Energy: 104, reason: "full_magic_list" },
        { MagicList: Buffer.alloc(60, 255), Class: 16, Energy: 104, reason: "scroll_class" },
        { MagicList: Buffer.alloc(60, 255), Class: 0, Energy: 39, reason: "scroll_energy" },
        { MagicList: Buffer.alloc(60, 255), Class: 0, Energy: 104, Life: 0, reason: "invalid_scroll_use" },
      ];
      for (const scenario of cases) {
        const { reason, ...fields } = scenario;
        await f
          .db("Character")
          .where("Name", "ScrollHero")
          .update({ Inventory: inventory(), Life: 60, ...fields });
        const before = await f.row(),
          request = await f.request(483, 1),
          result = await f.store.learnScroll(request);
        assert.equal(result.ok, false);
        assert.equal(result.reason, reason);
        assert.equal(result.revision, 1);
        assert.deepEqual(await f.row(), before);
        assert.deepEqual(await f.store.learnScroll(request), result);
      }
      await f
        .db("Character")
        .where("Name", "ScrollHero")
        .update({ MagicList: Buffer.alloc(59, 255) });
      await assert.rejects(f.store.learnScroll(await f.request(483, 1)), { status: 409 });
      await f.db("Character").where("Name", "ScrollHero").update({ MagicList: learned });
      await f.store.leave({ ...f.lease, name: "ScrollHero", epoch: input.epoch });
      const selected = await f.store.select({ ...f.lease, name: "ScrollHero" });
      assert.notEqual(selected.epoch, input.epoch);
      await assert.rejects(f.store.learnScroll(input), { status: 403 });
      assert.equal((await auditItemLocations(f.db)).ok, true);
    } finally {
      await f.close();
    }
  },
);
