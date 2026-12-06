import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { Characters } from "../src/characters.ts";
import { Sessions } from "../../authserver/src/sessions.ts";
import { readItemCatalog } from "../src/items/catalog.ts";
import { parseSkillDefinitions, skillFingerprint } from "../src/skills/definitions.ts";
import { auditItemLocations } from "../src/items/audit.ts";
import { worldFixture } from "../../gameserver/tests/world-fixture.ts";
const hash = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
for (const spell of [17, 3, 7, 1, 6, 9, 5, 8, 10, 13, 14])
  test(
    `spell-cost ${spell} atomically commits MP/AG/staff wear, rolls back a late failure, serializes replay and preserves unrelated fields`,
    { timeout: 30000 },
    async () => {
      const doc = JSON.parse(await readFile("config/skills/Skill.json", "utf8"));
      Object.assign(
        doc.skills.find((row: any) => row.id === spell),
        { mana: 2, abilityCost: 3 },
      );
      const skills = parseSkillDefinitions(doc),
        f = await worldFixture({ skills });
      try {
        const catalog = await readItemCatalog(""),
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
            server: "Spell",
          });
        if (login.result !== 1) throw Error("login failed");
        const lease = { account: login.account, owner, connection, token: login.token };
        await store.create({ ...lease, name: "SpellHero", classCode: 0 });
        const selected = await store.select({ ...lease, name: "SpellHero" });
        const row = () => f.db("Character").where("Name", "SpellHero").first(),
          initial = await row(),
          bytes = Buffer.from(initial.Inventory);
        Buffer.from([160, 0, 10, 0, 0, 0x44, 0x55, 0, 17, 29]).copy(bytes, 0);
        await f
          .db("Character")
          .where("Name", "SpellHero")
          .update({ Inventory: bytes, MagicList: Buffer.from([spell, 0, 0, ...Array(57).fill(255)]) });
        const before = await row(),
          input = {
            ...lease,
            name: "SpellHero",
            epoch: selected.epoch,
            request: randomUUID(),
            revision: 0,
            skill: spell,
            skillHash: skillFingerprint(skills.get(spell)!),
            inventoryHash: hash(bytes),
            ability: 10,
            wear: 0 as 0 | null,
          },
          post = (body: unknown, auth = true) =>
            fetch(f.dataUrl + "/characters/spell-cost", {
              method: "POST",
              headers: { ...(auth ? { authorization: "Bearer " + f.secret } : {}), "content-type": "application/json" },
              body: JSON.stringify(body),
            }),
          receipt = () => f.db.withSchema("mu_runtime").table("session_leases").where("account_id", "Audio").first(),
          old = await receipt(),
          serials = await f.db.withSchema("mu_runtime").table("item_serials").orderBy("serial");
        assert.equal((await post(input, false)).status, 401);
        for (const edit of [
          { skill: 15 },
          { skill: 26, heal: 0, life: 100 },
          { heal: 5, life: 100 },
          { wear: 1 },
          { wear: undefined },
          { ability: -1 },
          { ability: 65536 },
          { revision: -1 },
          { request: "bad" },
          { inventoryHash: "bad" },
          { skillHash: "bad" },
        ])
          assert.equal((await post({ ...input, ...edit })).status, 400, JSON.stringify(edit));
        assert.equal((await post({ ...input, epoch: randomUUID() })).status, 403);
        assert.equal((await post({ ...input, skillHash: "00".repeat(32) })).status, 409);
        await f.db.raw(
          "CREATE FUNCTION public.reject_spell_cost() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'injected spell failure'; END; $$",
        );
        await f.db.raw(
          "CREATE TRIGGER reject_spell_cost AFTER UPDATE OF inventory_revision ON mu_runtime.session_leases FOR EACH ROW EXECUTE FUNCTION public.reject_spell_cost()",
        );
        await assert.rejects(store.spellCost(input), { code: "P0001" });
        assert.deepEqual(await row(), before);
        assert.deepEqual(await receipt(), old);
        assert.equal((await auditItemLocations(f.db)).ok, true);
        await f.db.raw("DROP TRIGGER reject_spell_cost ON mu_runtime.session_leases");
        const results = await Promise.all(Array.from({ length: 6 }, () => store.spellCost(input))),
          result = results[0]!;
        for (const r of results) assert.deepEqual(r, result);
        assert.equal(result.ok, true);
        assert.equal(result.Mana, 58);
        assert.equal(result.Ability, 7);
        assert.equal(result.revision, 1);
        assert.deepEqual(result.changes, [{ slot: 0, durability: 9, removed: false }]);
        const after = await row(),
          expected = Buffer.from(bytes);
        expected[2] = 9;
        assert.deepEqual(after, { ...before, Mana: 58, Inventory: expected });
        assert.deepEqual(await f.db.withSchema("mu_runtime").table("item_serials").orderBy("serial"), serials);
        assert.equal((await auditItemLocations(f.db)).ok, true);
        await assert.rejects(store.spellCost({ ...input, ability: 11 }), { status: 409 });
        await f.db("Character").where("Name", "SpellHero").update({ Mana: 0 });
        const empty = { ...input, request: randomUUID(), revision: 1, inventoryHash: hash(expected) },
          denied = await store.spellCost(empty);
        assert.equal(denied.ok, false);
        assert.equal(denied.reason, "not_enough_mana");
        assert.equal(denied.revision, 1);
        assert.equal(denied.Inventory, expected.toString("hex"));
        assert.equal((await row()).Mana, 0);
        await f.db("Character").where("Name", "SpellHero").update({ Mana: 10 });
        const noAg = await store.spellCost({ ...empty, request: randomUUID(), ability: 2 });
        assert.equal(noAg.reason, "not_enough_ability");
        assert.equal((await row()).Mana, 10);
        const first = { ...empty, request: randomUUID() },
          second = { ...first, request: randomUUID() },
          races = await Promise.allSettled([store.spellCost(first), store.spellCost(second)]);
        assert.equal(races.filter((r) => r.status === "fulfilled").length, 1);
        assert.equal(races.filter((r) => r.status === "rejected").length, 1);
        assert.equal((await row()).Mana, 8);
        assert.equal((await row()).Inventory[2], 8);
      } finally {
        await f.close();
      }
    },
  );
test(
  "lethal spell EXP preserves captured MP after level-up while ordinary contribution EXP retains its refill",
  { timeout: 30000 },
  async () => {
    const f = await worldFixture();
    try {
      const skills = parseSkillDefinitions(JSON.parse(await readFile("config/skills/Skill.json", "utf8"))),
        store = new Characters(
          f.db,
          await readItemCatalog(""),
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
        sessions = new Sessions(f.db, f.secret);
      for (const [account, name, preserveMana] of [
        ["Audio", "CasterOne", true],
        ["Other", "OtherHero", false],
      ] as const) {
        const owner = randomUUID(),
          connection = randomUUID(),
          login = await sessions.login({
            account,
            password: "TestPass",
            owner,
            connection,
            ip: "127.0.0.1",
            server: "Spell",
          });
        if (login.result !== 1) throw Error("login failed");
        const lease = { account: login.account, owner, connection, token: login.token };
        await store.create({ ...lease, name, classCode: 0 });
        const selected = await store.select({ ...lease, name });
        let revision = 0;
        if (preserveMana) {
          const r = await f.db("Character").where("Name", name).first();
          await store.spellCost({
            ...lease,
            name,
            epoch: selected.epoch,
            request: randomUUID(),
            revision: 0,
            skill: 17,
            skillHash: skillFingerprint(skills.get(17)!),
            inventoryHash: hash(r.Inventory),
            ability: 10,
            wear: null,
          });
          revision = 1;
        }
        const input = {
            ...lease,
            name,
            epoch: selected.epoch,
            request: randomUUID(),
            revision,
            experience: 100,
            preserveMana,
          },
          result = await store.experience(input);
        assert.equal(result.cLevel, 2);
        assert.equal(result.MaxMana, 62);
        assert.equal(result.Mana, preserveMana ? 59 : 62);
        assert.deepEqual(await store.experience(input), result);
        assert.equal((await f.db("Character").where("Name", name).first()).Mana, result.Mana);
        await assert.rejects(store.experience({ ...input, preserveMana: !preserveMana }), { status: 409 });
      }
    } finally {
      await f.close();
    }
  },
);
