import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { World } from "../src/world.ts";
import { readSimulationSettings } from "../src/config/simulation.ts";
import { parseGmSystem } from "../src/config/gm-system.ts";
import { experienceThreshold } from "../../dataserver/src/experience.ts";
import { readMonsterSettings } from "../src/config/monsters.ts";
import { parseGmDrop } from "../src/drop-command.ts";
import { readItemDefinitions } from "../src/items/definitions.ts";
const items = await readItemDefinitions("config/items");
import { worldFixture, source, clientRoot, until } from "./world-fixture.ts";
function plain(text: string) {
  const packet = Buffer.alloc(14 + text.length);
  packet.set([0xc1, packet.length, 0]);
  packet.write("Imposter", 3, "ascii");
  packet.write(text, 13, "ascii");
  return packet;
}
const permissions = (drop: number) => ({
  moveall: 0,
  gg: 0,
  drop,
  banpost: 0,
  unbanpost: 0,
  banchar: 0,
  unbanchar: 0,
  reload: drop,
  setlevel: drop,
  setzen: drop,
});
test("the /drop arguments are validated against the item tables", async () => {
  const world = new World(
    new Map([[0, Buffer.alloc(65536)]]),
    undefined,
    undefined,
    readSimulationSettings({}),
    undefined,
    items,
  );
  assert.ok(items.size > 100);
  assert.equal(parseGmDrop("0 1 5 0 1 3 0", items)?.definition, 1);
  assert.equal(parseGmDrop("0 1 5 0 1 3 0", items)?.level, 5);
  for (const bad of [
    "",
    "0 1 5 0 1 3",
    "0 1 5 0 1 3 0 0",
    "16 1 0 0 0 0 0",
    "0 32 0 0 0 0 0",
    "0 1 16 0 0 0 0",
    "0 1 0 2 0 0 0",
    "0 1 0 0 0 8 0",
    "0 1 0 0 0 0 64",
    "0 -1 0 0 0 0 0",
    "0 x 0 0 0 0 0",
    "15 31 0 0 0 0 0",
  ])
    assert.equal(parseGmDrop(bad, items), null, bad);
  await world.close();
});
async function withGm(
  gmDrop: number | null,
  steps: (c: { notice: (text: string) => Promise<string>; db: any; world: World }) => Promise<void>,
) {
  const terrain = new Map([0].map((map) => [map, Buffer.alloc(65536)])),
    world = new World(
      terrain,
      undefined,
      undefined,
      readSimulationSettings({ MU_MONSTER_AI_ENABLED: "0" }),
      undefined,
      items,
    ),
    f = await worldFixture({
      world,
      gameOptions: {
        gameMasters: parseGmSystem({
          enabled: 1,
          gameMasters:
            gmDrop === null
              ? []
              : [{ name: "DropHero", expireDay: 1, expireMonth: 1, expireYear: 2100, ...permissions(gmDrop) }],
        }),
      },
    }),
    clients: any[] = [];
  try {
    const { NativeSession } = await source("/apps/desktop/session.ts"),
      { readBundledLoginProfile } = await source("/apps/desktop/bundled-login-profile.ts"),
      { rollingEncode } = await source("/packages/protocol/src/game-login.ts"),
      { decodeSystemNotice } = await source("/packages/protocol/src/system-notice.ts"),
      profile = await readBundledLoginProfile(clientRoot),
      packets: Buffer[] = [],
      client = new NativeSession(
        { host: "127.0.0.1", port: f.csPort },
        profile,
        () => {},
        (name: string) => Buffer.from(name, "ascii"),
        undefined,
        undefined,
        terrain.get(0),
      ),
      receive = client.receive.bind(client);
    clients.push(client);
    client.receive = (packet: Uint8Array, sequence: number | null) => {
      packets.push(Buffer.from(packet));
      receive(packet, sequence);
    };
    await client.refresh();
    await client.chooseServer(0);
    await until(() => client.snapshot().phase === "login", "login ready");
    client.login("Audio", "TestPass");
    await until(() => client.snapshot().phase === "characters", "roster ready");
    client.createCharacter("DropHero", 0);
    await until(() => client.snapshot().characters.length === 1, "create ready");
    client.createCharacter("DropOther", 0);
    await until(() => client.snapshot().characters.length === 2, "second create ready");
    await f.db("Character").where("Name", "DropHero").update({ cLevel: 60, MapNumber: 0, MapPosX: 130, MapPosY: 130 });
    if (gmDrop !== null) await f.db("Character").where("Name", "DropHero").update({ CtlCode: 8 });
    client.chooseCharacter(0);
    await until(() => client.snapshot().phase === "selected", "entry ready");
    await steps({
      db: f.db,
      world,
      notice: async (text) => {
        packets.length = 0;
        client.send(rollingEncode(plain(text), profile.rolling));
        await until(() => packets.some((p) => p[0] === 0xc1 && p[2] === 0x0d), "notice missing");
        await new Promise((r) => setTimeout(r, 150));
        const texts = packets
          .filter((p) => p[0] === 0xc1 && p[2] === 0x0d)
          .map((p) => Buffer.from(decodeSystemNotice(p)!.textBytes).toString("ascii"));
        return texts.at(-1)!;
      },
    });
  } finally {
    for (const c of clients) c.disconnect?.();
    await f.close();
  }
}
test("a Game Master /drop puts the described item on the ground at their feet", { timeout: 40000 }, async () => {
  await withGm(1, async ({ notice, db }) => {
    assert.equal(await notice("/drop"), "/drop GROUP ID LEVEL SKILL LUCK ADD EXC");
    assert.equal(await notice("/drop 0 1 5 0 1 3"), "/drop GROUP ID LEVEL SKILL LUCK ADD EXC");
    assert.equal(await notice("/drop 0 1 5 0 1 3 0"), "Item has been droped.");
    const rows = await db.withSchema("mu_runtime").table("ground_items").select();
    assert.equal(rows.length, 1);
    const item = Buffer.from(rows[0].item);
    assert.equal(item[0], 1);
    assert.equal(item[1], (5 << 3) | (1 << 2) | 3, "level 5, luck, +12 option bits");
    assert.deepEqual([rows[0].map_id, rows[0].x, rows[0].y], [0, 130, 130]);
    assert.equal(await notice("/drop 0 2 0 0 0 0 0"), "Item has been droped.", "a second drop uses a newer generation");
    assert.equal((await db.withSchema("mu_runtime").table("ground_items").select()).length, 2);
  });
});
test(
  "/drop is refused for a player who is not a Game Master or lacks the drop permission",
  { timeout: 40000 },
  async () => {
    await withGm(null, async ({ notice, db }) => {
      assert.equal(await notice("/drop 0 1 5 0 1 3 0"), "Only Game Masters can use the drop command.");
      assert.equal((await db.withSchema("mu_runtime").table("ground_items").select()).length, 0);
    });
    await withGm(0, async ({ notice, db }) => {
      assert.equal(await notice("/drop 0 1 5 0 1 3 0"), "You are not allowed to use the drop command.");
      assert.equal((await db.withSchema("mu_runtime").table("ground_items").select()).length, 0);
    });
  },
);
test("a Game Master sets the level and Zen of a character durably", { timeout: 40000 }, async () => {
  await withGm(1, async ({ notice, db }) => {
    assert.equal(await notice("/setlevel DropOther"), "Usage: /setlevel <name> <level 1-400>.");
    assert.equal(await notice("/setlevel DropOther 401"), "Usage: /setlevel <name> <level 1-400>.");
    assert.equal(await notice("/setlevel Nobody 50"), "No such character.");
    assert.equal(await notice("/setlevel DropOther 50"), "DropOther: level set to 50.");
    const other = await db("Character").where("Name", "DropOther").first();
    assert.equal(other.cLevel, 50);
    assert.equal(other.Experience, experienceThreshold(49));
    assert.equal(await notice("/setzen DropOther 123456"), "DropOther: zen set to 123456.");
    assert.equal((await db("Character").where("Name", "DropOther").first()).Money, 123456);
    assert.equal(await notice("/setzen DropOther 2000000001"), "Usage: /setzen <name> <zen>.");
    assert.equal(await notice("/setlevel DropHero 400"), "DropHero: level set to 400 (disconnected to apply).");
    assert.equal((await db("Character").where("Name", "DropHero").first()).cLevel, 400);
  });
  await withGm(0, async ({ notice, db }) => {
    assert.equal(await notice("/setlevel DropOther 50"), "You are not allowed to use the setlevel command.");
  });
  await withGm(null, async ({ notice }) => {
    assert.equal(await notice("/setzen DropOther 5"), "Only Game Masters can use the setzen command.");
  });
});
test("a Game Master reloads monsters, shops and tables without a restart", { timeout: 40000 }, async () => {
  await withGm(1, async ({ notice, world }) => {
    assert.equal(await notice("/reload"), "1 - Monsters, 2 - Shops, 3 - Tables");
    assert.equal(
      await notice("/reload 1"),
      "The monsters could not be reloaded; nothing changed.",
      "monsters disabled here",
    );
    world.monsterReload = { directory: "config/monsters", settings: readMonsterSettings({}) };
    assert.equal(world.monsters.size, 0);
    assert.equal(await notice("/reload monsters"), "Monsters reloaded successfully.");
    const first = world.monsters.size,
      sample = [...world.monsters.values()][0]!;
    assert.ok(first > 0);
    sample.life = 1;
    assert.equal(await notice("/reload 1"), "Monsters reloaded successfully.");
    assert.equal(world.monsters.size, first);
    const replaced = world.monsters.get(sample.id)!;
    assert.notEqual(replaced, sample, "a fresh object replaces the old monster");
    assert.equal(replaced.life, replaced.maxLife);
    assert.equal(await notice("/reload 2"), "Shops reloaded successfully.");
    let tables = 0;
    world.reloadTables = async () => {
      tables++;
    };
    assert.equal(await notice("/reload 3"), "Tables reloaded successfully.");
    assert.equal(tables, 1);
  });
  await withGm(0, async ({ notice }) => {
    assert.equal(await notice("/reload 2"), "You are not allowed to use the reload command.");
  });
  await withGm(null, async ({ notice }) => {
    assert.equal(await notice("/reload 2"), "Only Game Masters can use the reload command.");
  });
});
