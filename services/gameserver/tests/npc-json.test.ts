import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile, mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { parseMerchants, merchantsFromSpawns, merchantPacket } from "../src/merchants.ts";
import { readMonsterResources, parseMonsterSpawns } from "../src/monsters.ts";
import { World } from "../src/world.ts";
import { readMonsterSettings } from "../src/config/monsters.ts";
import { Characters } from "../../dataserver/src/characters.ts";
import { Sessions } from "../../authserver/src/sessions.ts";
import { worldFixture, source, clientRoot, until } from "./world-fixture.ts";
const root = "/home/zdev/Downloads/muserver 97d+99i/Data",
  disabled = readMonsterSettings({ MU_MONSTERS_ENABLED: "0" });
test("merchant JSON preserves legacy IDs, shops, coordinates and exact viewport bytes", async () => {
  const resources = await readMonsterResources("config/monsters"),
    fromJson = merchantsFromSpawns(resources.spawns),
    legacy = parseMerchants((await readFile(join(root, "MonsterSetBase.txt"))).toString("latin1"));
  assert.ok(fromJson.length > 0);
  assert.deepEqual(fromJson, legacy);
  assert.deepEqual(merchantPacket(fromJson), merchantPacket(legacy));
  const valid = { section: 0, definition: 253, map: 0, distance: 0, x: 182, y: 129, direction: 2 };
  for (const patch of [{ distance: 1 }, { direction: 9 }])
    assert.throws(() => merchantsFromSpawns(parseMonsterSpawns([{ ...valid, ...patch }])));
  assert.throws(() => merchantsFromSpawns(parseMonsterSpawns([valid, valid])), /Duplicate/);
  assert.deepEqual(
    merchantsFromSpawns(parseMonsterSpawns([{ ...valid, definition: 237, direction: 9 }])),
    [],
    "unsupported NPC roles stay inactive",
  );
});
test("NPC JSON edits remain active with monsters disabled and missing JSON never falls back to original source", async () => {
  const temp = await mkdtemp(join(tmpdir(), "mu-npc-json-"));
  try {
    await writeFile(join(temp, "Monster.json"), await readFile("config/monsters/Monster.json"));
    const row = { section: 0, definition: 253, map: 0, distance: 0, x: 182, y: 129, direction: 2 };
    await writeFile(join(temp, "Spawns.json"), JSON.stringify([row]));
    const first = await World.load(root, undefined, undefined, disabled, temp);
    assert.equal(first.monsters.size, 0);
    assert.equal(first.merchants.size, 1);
    assert.equal(first.merchants.get(1)!.x, 182);
    await writeFile(join(temp, "Spawns.json"), JSON.stringify([{ ...row, x: 183 }]));
    assert.equal(first.merchants.get(1)!.x, 182, "process-lifetime snapshot");
    assert.equal((await World.load(root, undefined, undefined, disabled, temp)).merchants.get(1)!.x, 183);
    await rm(join(temp, "Spawns.json"));
    await assert.rejects(World.load(root, undefined, undefined, disabled, temp), /ENOENT/);
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
});
test(
  "NativeSession sees the JSON-relocated shop and buys through real encoded commerce with source reference untouched",
  { timeout: 20000 },
  async () => {
    const temp = await mkdtemp(join(tmpdir(), "mu-npc-shop-")),
      sourceBefore = await readFile(join(root, "MonsterSetBase.txt"));
    let f: Awaited<ReturnType<typeof worldFixture>> | undefined, client: any;
    try {
      await writeFile(join(temp, "Monster.json"), await readFile("config/monsters/Monster.json"));
      await writeFile(
        join(temp, "Spawns.json"),
        JSON.stringify([{ section: 0, definition: 253, map: 0, distance: 0, x: 182, y: 129, direction: 2 }]),
      );
      f = await worldFixture({ monstersDirectory: temp });
      const store = new Characters(f.db),
        sessions = new Sessions(f.db, f.secret),
        owner = randomUUID(),
        connection = randomUUID(),
        login = await sessions.login({
          account: "Audio",
          password: "TestPass",
          owner,
          connection,
          ip: "127.0.0.1",
          server: "JsonShop",
        });
      if (login.result !== 1) throw Error("login failed");
      const lease = { account: login.account, owner, connection, token: login.token };
      await store.create({ ...lease, name: "JsonHero", classCode: 0 });
      await f.db("Character").where("Name", "JsonHero").update({ Money: 1000 });
      await sessions.release(lease);
      const { NativeSession } = await source("/apps/desktop/session.ts"),
        { readBundledLoginProfile } = await source("/apps/desktop/bundled-login-profile.ts"),
        profile = await readBundledLoginProfile(clientRoot);
      client = new NativeSession(
        { host: "127.0.0.1", port: f.csPort },
        profile,
        () => {},
        (name: string) => Buffer.from(name, "ascii"),
      );
      await client.refresh();
      await client.chooseServer(0);
      await until(() => client.snapshot().phase === "login", "login ready");
      client.login("Audio", "TestPass");
      await until(() => client.snapshot().phase === "characters", "roster ready");
      client.chooseCharacter(0);
      await until(
        () =>
          client.snapshot().phase === "selected" &&
          client.snapshot().creatures?.some((m: any) => m.definition === 253 && m.x === 182 && m.y === 129),
        "relocated JSON NPC missing",
      );
      client.talkToShop(1);
      await until(() => client.snapshot().npcConversation?.items?.length > 0, "shop stock missing");
      client.purchaseShopItem(0);
      await until(() => client.snapshot().entry.money === 917, "durable purchase missing");
      const saved = await f.db("Character").where("Name", "JsonHero").first();
      assert.equal(saved.Money, 917);
      assert.notEqual(saved.Inventory.toString("hex"), "ff".repeat(760));
      assert.deepEqual(await readFile(join(root, "MonsterSetBase.txt")), sourceBefore);
    } finally {
      client?.disconnect();
      await f?.close();
      await rm(temp, { recursive: true, force: true });
    }
  },
);
