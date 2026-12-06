import { readMonsterSettings } from "../src/config/monsters.ts";
import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile, rm, cp } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { readCharacterSettings } from "../../dataserver/src/config/characters.ts";
import { readGameplaySettings } from "../src/config/gameplay.ts";
import { readGameProfile } from "../src/protocol.ts";
import { mapEntry } from "../src/character-packets.ts";
import { readItemCatalog } from "../../dataserver/src/items/catalog.ts";
import { World } from "../src/world.ts";
import { worldFixture, source, clientRoot, until } from "./world-fixture.ts";
import { importConfiguration } from "../../../tools/development/import-config.mjs";
const dataRoot = "/home/zdev/Downloads/muserver 97d+99i/Data";
test("operator settings match DarksTeam defaults and reject invalid numeric values", () => {
  assert.deepEqual(readCharacterSettings(), {
    maxLevel: 400,
    startingLevelUpPoints: 0,
    startingZen: 0,
    pointsPerLevel: [8, 8, 8, 10],
  });
  assert.deepEqual(readGameplaySettings(), {
    maxLevel: 400,
    experienceRate: 400,
    itemDropPercent: 70,
    tradeDisabledMaps: [],
    vipBonusExperience: 100,
    partyExperience: { plain: [120, 150, 170, 190], set: [120, 200, 230, 260] },
  });
  const characters = readCharacterSettings({
    MU_STARTING_LEVEL_UP_POINTS: "123",
    MU_STARTING_ZEN: "9876",
    MU_ELF_POINTS_PER_LEVEL: "12",
  });
  assert.equal(characters.startingLevelUpPoints, 123);
  assert.equal(characters.startingZen, 9876);
  assert.equal(characters.pointsPerLevel[2], 12);
  for (const name of [
    "MU_STARTING_LEVEL_UP_POINTS",
    "MU_STARTING_ZEN",
    "MU_WIZARD_POINTS_PER_LEVEL",
    "MU_KNIGHT_POINTS_PER_LEVEL",
    "MU_ELF_POINTS_PER_LEVEL",
    "MU_GLADIATOR_POINTS_PER_LEVEL",
  ])
    for (const value of ["", "-1", "1.5", "1e2", "NaN", " 8", "999999999999999999"])
      assert.throws(() => readCharacterSettings({ [name]: value }), new RegExp(name));
  for (const [name, value] of [
    ["MU_MAX_LEVEL", "401"],
    ["MU_MAX_LEVEL", "0"],
    ["MU_EXPERIENCE_RATE", "100001"],
    ["MU_ITEM_DROP_PERCENT", "101"],
  ])
    assert.throws(() => readGameplaySettings({ [name!]: value }), new RegExp(name!));
  for (const name of ["MU_MAX_LEVEL", "MU_EXPERIENCE_RATE", "MU_ITEM_DROP_PERCENT"])
    for (const value of ["", "-1", "1.5", "NaN", " 8"])
      assert.throws(() => readGameplaySettings({ [name]: value }), new RegExp(name));
  assert.deepEqual(readGameplaySettings({}).tradeDisabledMaps, []);
  assert.deepEqual(readGameplaySettings({ MU_TRADE_DISABLED_MAPS: "6,10" }).tradeDisabledMaps, [6, 10]);
  for (const value of ["6,", ",6", "17", "6,6", "a", "-1", " 6"])
    assert.throws(() => readGameplaySettings({ MU_TRADE_DISABLED_MAPS: value }), /MU_TRADE_DISABLED_MAPS/, value);
  const party = readGameplaySettings({ MU_PARTY_EXP_3_PLAYERS: "0", MU_PARTY_SET_EXP_5_PLAYERS: "1000" });
  assert.deepEqual(party.partyExperience, { plain: [120, 0, 170, 190], set: [120, 200, 230, 1000] });
  for (const name of ["MU_PARTY_EXP_2_PLAYERS", "MU_PARTY_EXP_5_PLAYERS", "MU_PARTY_SET_EXP_3_PLAYERS"])
    for (const value of ["", "-1", "1001", "1.5", " 8", "x"])
      assert.throws(() => readGameplaySettings({ [name]: value }), new RegExp(name), value);
  assert.ok(Object.isFrozen(party.partyExperience.plain));
  assert.ok(Object.isFrozen(characters) && Object.isFrozen(characters.pointsPerLevel));
});
test("client identity env overrides are validated independently and retain external encryption keys", async () => {
  const original = await readGameProfile(dataRoot),
    env = { MU_CLIENT_VERSION: "0.97.05", MU_CLIENT_SERIAL: "0123456789ABCDEF" },
    changed = await readGameProfile(dataRoot, env);
  assert.equal(changed.version.toString(), "09705");
  assert.equal(changed.serial.toString(), env.MU_CLIENT_SERIAL);
  assert.deepEqual(changed.decrypt, original.decrypt);
  assert.deepEqual(changed.encrypt, original.encrypt);
  assert.deepEqual(await readGameProfile(dataRoot, { MU_CLIENT_VERSION: "", MU_CLIENT_SERIAL: "" }), original);
  assert.deepEqual(
    (await readGameProfile(dataRoot, { MU_CLIENT_VERSION: env.MU_CLIENT_VERSION })).serial,
    original.serial,
  );
  for (const [key, value] of [
    ["MU_CLIENT_VERSION", "09704"],
    ["MU_CLIENT_SERIAL", "short"],
    ["MU_CLIENT_SERIAL", "0123456789ABCDE\n"],
  ])
    await assert.rejects(readGameProfile(dataRoot, { [key!]: value }), new RegExp(key!));
  const temp = await mkdtemp(join(tmpdir(), "mu-identity-"));
  try {
    await cp(join(dataRoot, "Dec1.dat"), join(temp, "Dec1.dat"));
    await cp(join(dataRoot, "Enc2.dat"), join(temp, "Enc2.dat"));
    assert.deepEqual(
      await readGameProfile(temp, env),
      changed,
      "Both env overrides remove legacy commonloc dependency",
    );
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
});
test("organized resource directories are active, imported byte-exact and never overwrite operator edits", async () => {
  const temp = await mkdtemp(join(tmpdir(), "mu-config-"));
  try {
    const first = await importConfiguration(dataRoot, temp);
    assert.equal(first.copied, 39);
    const skillPath = join(temp, "skills/Skill.json"),
      skillDocument = JSON.parse(await readFile(skillPath, "utf8"));
    assert.equal(skillDocument.skills.length, 45);
    skillDocument.skills.find((row: any) => row.id === 17).mana = 7;
    const customSkills = JSON.stringify(skillDocument);
    await writeFile(skillPath, customSkills);
    assert.ok(JSON.parse(await readFile(join(temp, "shops/shop9.json"), "utf8"))._comment.includes("Craftsman"));
    const imported = await readItemCatalog(dataRoot, join(temp, "shops"), join(temp, "items"));
    const checkedIn = await readItemCatalog(dataRoot, "config/shops");
    assert.deepEqual(
      [...checkedIn.shops],
      [...imported.shops],
      "Checked-in normalized text preserves all source entries",
    );
    assert.equal(imported.shops.get(9)!.length, 29);
    const world = await World.load(
      dataRoot,
      join(temp, "maps"),
      readGameplaySettings({ MU_MAX_LEVEL: "350" }),
      readMonsterSettings({ MU_MONSTERS_ENABLED: "0" }),
      "config/monsters",
    );
    assert.equal(world.gameplay.maxLevel, 350);
    assert.ok(world.valid(3, 180, 117));
    const custom = JSON.stringify({
      _comment: "Operator shop",
      items: [
        {
          _comment: "Small Healing Potion",
          group: 14,
          index: 1,
          level: 0,
          durability: 1,
          skill: 0,
          luck: 0,
          option: 0,
          excellent: 0,
        },
      ],
    });
    await writeFile(join(temp, "shops/shop9.json"), custom);
    const second = await importConfiguration(dataRoot, temp);
    assert.equal(second.copied, 0);
    assert.equal(second.retained, 39);
    assert.equal(await readFile(skillPath, "utf8"), customSkills);
    assert.equal(await readFile(join(temp, "shops/shop9.json"), "utf8"), custom);
    assert.equal((await readItemCatalog(dataRoot, join(temp, "shops"))).shops.get(9)!.length, 1);
    const terrain = await readFile(join(temp, "maps/Terrain1.att"));
    terrain[3 + 128 * 256 + 182] = 12;
    await writeFile(join(temp, "maps/Terrain1.att"), terrain);
    assert.equal(
      (
        await World.load(
          dataRoot,
          join(temp, "maps"),
          undefined,
          readMonsterSettings({ MU_MONSTERS_ENABLED: "0" }),
          "config/monsters",
        )
      ).valid(0, 182, 128),
      false,
    );
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
});
test(
  "env starting points/Zen reach actual creation, SQL and entry; changed serial rejects old client",
  { timeout: 20000 },
  async () => {
    const settings = readCharacterSettings({
        MU_STARTING_LEVEL_UP_POINTS: "123",
        MU_STARTING_ZEN: "9876",
        MU_WIZARD_POINTS_PER_LEVEL: "9",
      }),
      env = { MU_CLIENT_VERSION: "0.97.05", MU_CLIENT_SERIAL: "0123456789ABCDEF" },
      f = await worldFixture({ characterSettings: settings, profileEnvironment: env }),
      clients: any[] = [];
    try {
      const { NativeSession } = await source("/apps/desktop/session.ts"),
        { readBundledLoginProfile } = await source("/apps/desktop/bundled-login-profile.ts"),
        base = await readBundledLoginProfile(clientRoot);
      async function login(profile: any) {
        const client = new NativeSession(
          { host: "127.0.0.1", port: f.csPort },
          profile,
          () => {},
          (name: string) => Buffer.from(name, "ascii"),
        );
        clients.push(client);
        await client.refresh();
        await client.chooseServer(0);
        await until(() => client.snapshot().phase === "login", "login ready");
        client.login("Audio", "TestPass");
        return client;
      }
      const old = await login({ ...base, version: Buffer.from("09705") });
      await until(() => old.snapshot().phase === "error", "Old client identity not refused");
      assert.equal((await f.db("MEMB_STAT").where("memb___id", "Audio").first())?.ConnectStat ?? 0, 0);
      const client = await login({ ...base, version: Buffer.from("09705"), serial: Buffer.from(env.MU_CLIENT_SERIAL) });
      await until(() => client.snapshot().phase === "characters", "matching identity not admitted");
      client.createCharacter("EnvHero", 0);
      await until(() => client.snapshot().characters?.length === 1, "create character");
      client.chooseCharacter(0);
      await until(() => client.snapshot().phase === "selected", "entry ready");
      const hero = await f.db("Character").where("Name", "EnvHero").first();
      assert.equal(hero.LevelUpPoint, 123);
      assert.equal(hero.Money, 9876);
      assert.equal(client.snapshot().entry.money, 9876);
      assert.equal(client.snapshot().entry.points, 123);
      const wire = mapEntry(
        {
          ...hero,
          Inventory: hero.Inventory.toString("hex"),
          MagicList: hero.MagicList.toString("hex"),
          Quest: hero.Quest.toString("hex"),
        },
        { startingLevelUpPoints: 123, pointsPerLevel: 9 },
      );
      assert.equal(wire.readUInt16LE(16), 123);
      assert.equal(wire.readInt16LE(46), 0);
      const level2 = mapEntry(
        {
          ...hero,
          cLevel: 2,
          LevelUpPoint: 132,
          Inventory: hero.Inventory.toString("hex"),
          MagicList: hero.MagicList.toString("hex"),
          Quest: hero.Quest.toString("hex"),
        },
        { startingLevelUpPoints: 123, pointsPerLevel: 9 },
      );
      assert.equal(level2.readInt16LE(46), 0, "Configured points per level bind the entry baseline");
    } finally {
      for (const client of clients) client.disconnect();
      await f.close();
    }
  },
);
