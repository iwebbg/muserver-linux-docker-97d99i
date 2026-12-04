import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Sessions } from "../../authserver/src/sessions.ts";
import { Characters } from "../../dataserver/src/characters.ts";
import { worldFixture, source, clientRoot, until } from "./world-fixture.ts";

test(
  "creation rejects unsupported or locked classes, rolls back roster failure and serializes names/slots",
  { timeout: 20000 },
  async () => {
    const f = await worldFixture();
    try {
      const owner = randomUUID(),
        connection = randomUUID();
      const login = await new Sessions(f.db, f.secret).login({
        account: "Audio",
        password: "TestPass",
        owner,
        connection,
        ip: "127.0.0.1",
        server: "Characters",
      });
      if (login.result !== 1) throw Error("login failed");
      const lease = { account: login.account, owner, connection, token: login.token };
      const store = new Characters(f.db);
      for (const classCode of [1, 2, 8, 17, 33, 48, 255, -1, 16.5, "16", null])
        assert.deepEqual(await store.create({ ...lease, name: "Rejected", classCode: classCode as number }), {
          result: 0,
        });
      assert.equal((await f.db("Character").count("* as n"))[0]!.n, "0");
      await f.db.raw(
        "CREATE FUNCTION public.reject_creation() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'injected roster failure'; END; $$",
      );
      await f.db.raw(
        'CREATE TRIGGER reject_creation BEFORE UPDATE ON "AccountCharacter" FOR EACH ROW EXECUTE FUNCTION public.reject_creation()',
      );
      await assert.rejects(store.create({ ...lease, name: "Rollback", classCode: 16 }), { code: "P0001" });
      assert.equal((await f.db("Character").where("Name", "Rollback")).length, 0);
      assert.equal((await store.list(lease)).characters.length, 0);
      await f.db.raw('DROP TRIGGER reject_creation ON "AccountCharacter"');
      await f.db.raw("DROP FUNCTION public.reject_creation()");
      const race = await Promise.all(
        ["TwinHero", "twinhero"].map((name) => store.create({ ...lease, name, classCode: 16 })),
      );
      assert.equal(race.filter((r) => r.result === 1).length, 1);
      const more = await Promise.all(
        ["KnightTwo", "ElfThree", "WizardFour", "KnightFive", "Overflow"].map((name, i) =>
          store.create({ ...lease, name, classCode: [16, 32, 0, 16, 32][i]! }),
        ),
      );
      assert.equal(more.filter((r) => r.result === 1).length, 4);
      const roster = (await store.list(lease)).characters;
      assert.deepEqual(
        roster.map((c) => c.slot),
        [0, 1, 2, 3, 4],
      );
      assert.equal((await f.db("Character").count("* as n"))[0]!.n, "5");
    } finally {
      await f.close();
    }
  },
);

test(
  "actual NativeSession creates all basic classes, enters their maps and reconnects with exact stats/skills",
  { timeout: 25000 },
  async () => {
    const f = await worldFixture(),
      clients: any[] = [];
    try {
      const { NativeSession } = await source("/apps/desktop/session.ts"),
        { readBundledLoginProfile } = await source("/apps/desktop/bundled-login-profile.ts"),
        { decodeCharacterAppearance } = await source("/packages/game/src/character-appearance.ts"),
        profile = await readBundledLoginProfile(clientRoot);
      async function connect() {
        const client = new NativeSession(
          { host: "127.0.0.1", port: f.csPort },
          profile,
          () => {},
          (name: string) => Buffer.from(name, "ascii"),
          undefined,
          undefined,
          undefined,
          undefined,
          undefined,
          // Headless session has no renderer map registry; fixture loads these terrains.
          { movementMapAvailable: (map: number) => map === 0 || map === 3 },
        );
        clients.push(client);
        await client.refresh();
        await client.chooseServer(0);
        await until(() => client.snapshot().phase === "login", "Login not ready");
        client.login("Audio", "TestPass");
        await until(() => client.snapshot().phase === "characters", "Roster not ready");
        return client;
      }
      let client = await connect();
      const cases = [
        { name: "WizardOne", base: 0, stats: [18, 18, 15, 30], life: 60, mana: 60, map: 0, x: 182, y: 128 },
        { name: "KnightTwo", base: 1, stats: [28, 20, 25, 10], life: 110, mana: 20, map: 0, x: 182, y: 128 },
        { name: "ElfThree", base: 2, stats: [22, 25, 20, 15], life: 80, mana: 30, map: 3, x: 180, y: 117 },
      ];
      for (const c of cases) {
        client.createCharacter(c.name, c.base);
        await until(
          () => client.snapshot().phase === "characters" && client.snapshot().characters.length === c.base + 1,
          "Creation failed",
        );
      }
      for (const c of cases) {
        const listed = client.snapshot().characters.find((row: any) => row.name === c.name);
        assert.equal(listed.classCode, c.base);
        assert.equal(decodeCharacterAppearance(listed.appearance).wings, null);
        assert.ok(f.world.valid(c.map, c.x, c.y));
        client.chooseCharacter(listed.slot);
        await until(
          () => client.snapshot().phase === "selected" && Array.isArray(client.snapshot().skills),
          "Entry not ready",
        );
        const entry = client.snapshot().entry;
        assert.deepEqual([entry.strength, entry.agility, entry.vitality, entry.energy], c.stats);
        assert.equal(entry.map, c.map);
        assert.deepEqual([client.snapshot().position.x, client.snapshot().position.y], [c.x, c.y]);
        assert.equal(entry.money, 0);
        assert.deepEqual([entry.life, entry.maxLife, entry.mana, entry.maxMana], [c.life, c.life, c.mana, c.mana]);
        assert.deepEqual(client.snapshot().inventory, []);
        assert.deepEqual(client.snapshot().skills, c.base === 0 ? [{ slot: 0, definition: 17, opaque: 1 }] : []);
        const saved = await f.db("Character").where("Name", c.name).first();
        assert.equal(saved.Class, c.base << 4);
        assert.deepEqual([saved.Life, saved.MaxLife, saved.Mana, saved.MaxMana], [c.life, c.life, c.mana, c.mana]);
        assert.deepEqual(saved.Inventory, Buffer.alloc(760, 255));
        client.switchCharacter();
        await until(() => client.snapshot().phase === "characters", "Switch failed");
      }
      client.disconnect();
      await until(
        async () => (await f.db("MEMB_STAT").where("memb___id", "Audio").first()).ConnectStat === 0,
        "Disconnect cleanup",
      );
      client = await connect();
      client.chooseCharacter(2);
      await until(
        () => client.snapshot().phase === "selected" && Array.isArray(client.snapshot().skills),
        "Elf reconnect failed",
      );
      assert.equal(client.snapshot().entry.map, 3);
      assert.equal(client.snapshot().entry.strength, 22);
      assert.deepEqual(client.snapshot().skills, []);
      const target = [
        { x: 181, y: 117 },
        { x: 180, y: 118 },
        { x: 179, y: 117 },
        { x: 180, y: 116 },
      ].find((p) => f.world.valid(3, p.x, p.y));
      assert.ok(target, "Noria spawn has no traversable neighbor");
      client.requestMovement([{ x: 180, y: 117 }, target]);
      await until(
        () =>
          [...f.world.actors.values()].some(
            (a) => a.hero.Name === "ElfThree" && a.hero.MapPosX === target.x && a.hero.MapPosY === target.y,
          ),
        "Noria movement did not advance",
      );
      client.disconnect();
      await until(
        async () => (await f.db("MEMB_STAT").where("memb___id", "Audio").first()).ConnectStat === 0,
        "Noria leave cleanup",
      );
      client = await connect();
      client.chooseCharacter(2);
      await until(() => client.snapshot().phase === "selected", "Noria movement reconnect failed");
      assert.equal(client.snapshot().entry.map, 3);
      assert.deepEqual([client.snapshot().position.x, client.snapshot().position.y], [target.x, target.y]);
      client.disconnect();
      await until(
        async () => (await f.db("MEMB_STAT").where("memb___id", "Audio").first()).ConnectStat === 0,
        "MG setup disconnect",
      );
      // Level is seeded only in this isolated DB; gameplay leveling is not implemented yet.
      await f.db("Character").where("Name", "WizardOne").update({ cLevel: 220 });
      client = await connect();
      assert.equal(client.snapshot().characters.find((row: any) => row.name === "WizardOne").level, 220);
      client.createCharacter("MagicGlad", 3);
      await until(
        () => client.snapshot().phase === "characters" && client.snapshot().characters.length === 4,
        "Unlocked MG creation failed",
      );
      assert.equal(client.snapshot().characters[3].classCode, 3);
      client.chooseCharacter(3);
      await until(
        () => client.snapshot().phase === "selected" && Array.isArray(client.snapshot().skills),
        "MG entry failed",
      );
      const mg = client.snapshot().entry;
      assert.deepEqual(
        [mg.map, mg.strength, mg.agility, mg.vitality, mg.energy, mg.life, mg.maxLife, mg.mana, mg.maxMana],
        [0, 26, 26, 26, 26, 110, 110, 60, 60],
      );
      assert.deepEqual(client.snapshot().skills, []);
      assert.deepEqual(client.snapshot().inventory, []);
      assert.equal(mg.money, 0);
    } finally {
      for (const client of clients) client.disconnect();
      await f.close();
    }
  },
);

test(
  "MG requires an owned roster character at220, rejects219 and foreign/orphan levels, and serializes creation",
  { timeout: 20000 },
  async () => {
    const f = await worldFixture();
    try {
      const store = new Characters(f.db),
        sessions = new Sessions(f.db, f.secret);
      async function login(account: string) {
        const owner = randomUUID(),
          connection = randomUUID();
        const result = await sessions.login({
          account,
          password: "TestPass",
          owner,
          connection,
          ip: "127.0.0.1",
          server: "MG",
        });
        if (result.result !== 1) throw Error("login failed");
        return { account: result.account, owner, connection, token: result.token };
      }
      const own = await login("Audio"),
        foreign = await login("Other");
      await store.create({ ...own, name: "Qualifier", classCode: 16 });
      await store.create({ ...foreign, name: "Foreign", classCode: 0 });
      await f.db("Character").where("Name", "Foreign").update({ cLevel: 400 });
      await f.db("Character").where("Name", "Qualifier").update({ cLevel: 219 });
      const request = { ...own, name: "LockedMG", classCode: 48 };
      assert.deepEqual(await store.create(request), { result: 0 });
      // Even a corrupted roster entry cannot borrow another account's eligibility.
      await f.db("AccountCharacter").where("Id", "Audio").update({ GameID2: "Foreign" });
      assert.deepEqual(await store.create(request), { result: 0 });
      await f.db("AccountCharacter").where("Id", "Audio").update({ GameID2: null });
      const copy = await f.db("Character").where("Name", "Foreign").first();
      await f.db("Character").insert({ ...copy, Name: "OrphanHigh", AccountID: "Audio" });
      assert.deepEqual(await store.create(request), { result: 0 });
      assert.equal((await f.db("Character").where("Name", "LockedMG")).length, 0);
      await f.db("Character").where("Name", "Qualifier").update({ cLevel: 220 });
      const results = await Promise.all(Array.from({ length: 4 }, () => store.create(request)));
      assert.equal(results.filter((r) => r.result === 1).length, 1);
      const row = await f.db("Character").where("Name", "LockedMG").first();
      assert.deepEqual(
        [row.Class, row.cLevel, row.Strength, row.Dexterity, row.Vitality, row.Energy, row.Life, row.Mana],
        [48, 1, 26, 26, 26, 26, 110, 60],
      );
      assert.equal((await store.list(own)).characters.length, 2);
      // Eligibility is re-evaluated, rather than cached from an earlier roster.
      await f.db("Character").where("Name", "Qualifier").update({ cLevel: 219 });
      assert.deepEqual(await store.create({ ...request, name: "AnotherMG" }), { result: 0 });
    } finally {
      await f.close();
    }
  },
);
