import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { Sessions } from "../../authserver/src/sessions.ts";
import { Characters } from "../../dataserver/src/characters.ts";
import { readFile } from "node:fs/promises";
import { characterTemplate, starterItems } from "../../dataserver/src/character-template.ts";
import { readItemCatalog } from "../../dataserver/src/items/catalog.ts";
import { worldFixture, source, clientRoot, until } from "./world-fixture.ts";

const expectedStarters = new Map([
  [0, []],
  [16, [[0, "2000120000000000ffff"]]],
  [
    32,
    [
      [0, "8f00ff0000000000ffff"],
      [1, "8000140000000000ffff"],
    ],
  ],
  [
    48,
    [
      [0, "0100160000000000ffff"],
      [1, "c000160000000000ffff"],
    ],
  ],
] as const);
function assertStarters(inventory: Buffer, classCode: number) {
  const expected = Buffer.alloc(760, 255),
    copy = Buffer.from(inventory),
    serials: number[] = [];
  for (const [slot, hex] of expectedStarters.get(classCode as 0 | 16 | 32 | 48)!) {
    Buffer.from(hex, "hex").copy(expected, slot * 10);
    if (!(classCode === 32 && slot === 0)) {
      const serial = copy.readUInt32BE(slot * 10 + 3);
      assert.ok(serial > 0 && serial <= 2147483647);
      serials.push(serial);
      copy.fill(0, slot * 10 + 3, slot * 10 + 7);
    }
  }
  assert.deepEqual(copy, expected);
  assert.equal(new Set(serials).size, serials.length);
  return serials;
}
test("starter item10 bytes match supplied DefaultClassType and DarksTeam serial metadata", async () => {
  const sql = await readFile(
    "/home/zdev/Documents/GitHub/MU-0.97d-Full/Source/MuServer/servers/spider-emu/DataServer Source/WZ_CreateCharacter.sql",
    "utf16le",
  );
  const catalog = await readItemCatalog("/home/zdev/Downloads/muserver 97d+99i/Data");
  let count = 0;
  for (const line of sql.split(/\r?\n/)) {
    if (!line.startsWith("INSERT ")) continue;
    const values = line
        .split("VALUES (")[1]!
        .replace(/\)\s*$/, "")
        .split(", "),
      classCode = Number(values[0]);
    const source = Buffer.from(values[5]!.slice(2), "hex");
    assert.deepEqual(characterTemplate(classCode)!.Inventory, source);
    for (const item of starterItems(classCode)) {
      const definition = item.bytes[0]! | ((item.bytes[7]! & 128) << 1);
      assert.equal(catalog.definitions.get(definition)!.serial, item.serial);
    }
    count++;
  }
  assert.equal(count, 4);
});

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
      assert.equal((await f.db.withSchema("mu_runtime").table("item_serials").count("* as n"))[0]!.n, "0");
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
      const serials: number[] = [];
      for (const row of await f.db("Character").where("AccountID", "Audio"))
        serials.push(...assertStarters(row.Inventory, row.Class));
      assert.equal(new Set(serials).size, serials.length);
      assert.equal(
        Number((await f.db.withSchema("mu_runtime").table("item_serials").count("* as n"))[0]!.n),
        serials.length,
      );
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
        assert.deepEqual(
          client.snapshot().inventory.map((item: any) => [item.slot, item.definition, item.durability]),
          c.base === 0
            ? []
            : c.base === 1
              ? [[0, 32, 18]]
              : [
                  [0, 143, 255],
                  [1, 128, 20],
                ],
        );
        assert.deepEqual(client.snapshot().skills, c.base === 0 ? [{ slot: 0, definition: 17, opaque: 1 }] : []);
        const saved = await f.db("Character").where("Name", c.name).first();
        assert.equal(saved.Class, c.base << 4);
        assert.deepEqual([saved.Life, saved.MaxLife, saved.Mana, saved.MaxMana], [c.life, c.life, c.mana, c.mana]);
        assertStarters(saved.Inventory, c.base << 4);
        if (c.base === 1) {
          const catalog = await readItemCatalog("/home/zdev/Downloads/muserver 97d+99i/Data"),
            dimensions = new Map(
              [...catalog.definitions].map(([definition, item]) => [
                definition,
                { width: item.width, height: item.height },
              ]),
            );
          client.moveInventoryItem(0, 12, dimensions);
          await until(() => client.snapshot().inventoryMove?.pending === false, "Starter axe unequip did not finish");
          assert.equal(client.snapshot().inventoryMove.result, "accepted");
          assert.deepEqual(
            (await f.db("Character").where("Name", c.name).first()).Inventory.subarray(120, 130),
            saved.Inventory.subarray(0, 10),
          );
          client.moveInventoryItem(12, 0, dimensions);
          await until(() => client.snapshot().inventoryMove?.pending === false, "Starter axe equip did not finish");
          assert.equal(client.snapshot().inventoryMove.result, "accepted");
          assert.deepEqual((await f.db("Character").where("Name", c.name).first()).Inventory, saved.Inventory);
        }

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
      assert.deepEqual(
        client.snapshot().inventory.map((item: any) => [item.slot, item.definition, item.durability]),
        [
          [0, 1, 22],
          [1, 192, 22],
        ],
      );
      const serials: number[] = [];
      for (const row of await f.db("Character").where("AccountID", "Audio"))
        serials.push(...assertStarters(row.Inventory, row.Class));
      assert.equal(serials.length, 4);
      assert.equal(new Set(serials).size, 4);
      const reserved = await f.db.withSchema("mu_runtime").table("item_serials").select("serial");
      assert.deepEqual(
        reserved.map((row) => Number(row.serial)).sort((a, b) => a - b),
        serials.sort((a, b) => a - b),
      );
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
