import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { statAllocation, statAllocationReply } from "../src/stat-allocation.ts";
import type { Hero } from "../src/character-packets.ts";
import { characterTemplate } from "../../dataserver/src/character-template.ts";
import { readCharacterSettings } from "../../dataserver/src/config/characters.ts";
import { readAddCommandSettings } from "../../dataserver/src/config/add-command.ts";
import { worldFixture, source, clientRoot, until } from "./world-fixture.ts";
function hero(): Hero {
  const h = characterTemplate(16)!;
  return {
    ...h,
    Name: "PointHero",
    cLevel: 1,
    LevelUpPoint: 4,
    Money: 1000,
    Experience: 0,
    PkLevel: 3,
    CtlCode: 0,
    DbVersion: 1,
    MapNumber: 0,
    MapPosX: 100,
    MapPosY: 100,
    MapDir: 3,
    Inventory: h.Inventory.toString("hex"),
    MagicList: h.MagicList.toString("hex"),
    Quest: "ff".repeat(50),
  };
}
test("stat button requires exact direct C1/F3/06 and sends source ten-byte replies", async () => {
  const request = Buffer.from("c105f30602", "hex");
  assert.equal(statAllocation(request, 0xc1), 2);
  assert.throws(() => statAllocation(request, 0xc3));
  for (const hex of ["c105f30604", "c106f3060200", "c105f30502"])
    assert.throws(() => statAllocation(Buffer.from(hex, "hex"), 0xc1));
  const h = hero(),
    reply = {
      ...h,
      ok: true,
      reason: "added",
      revision: 1,
      Vitality: 26,
      LevelUpPoint: 3,
      MaxLife: 113,
      levelRules: { startingLevelUpPoints: 4, pointsPerLevel: 8 },
    },
    result = statAllocationReply(h, reply, 0, 2),
    { decodeStatAllocationResult } = await source("/packages/protocol/src/stat-allocation.ts");
  assert.equal(result.packet.toString("hex"), "c10af306120071001a00");
  assert.deepEqual(decodeStatAllocationResult(result.packet), {
    result: 18,
    success: true,
    stat: 2,
    maximum: 113,
    maxAbility: 26,
  });
  for (const edit of [
    { revision: 2 },
    { Life: 113 },
    { Money: 999 },
    { Strength: 29 },
    { LevelUpPoint: 2 },
    { MaxLife: 114 },
  ])
    assert.throws(() => statAllocationReply(h, { ...reply, ...edit }, 0, 2));
  const refused = statAllocationReply(h, { ...h, ok: false, revision: 0 }, 0, 2);
  assert.equal(refused.packet.toString("hex"), "c10af306000000000000");
  assert.throws(() => statAllocationReply(h, { ...h, ok: false, revision: 0, LevelUpPoint: 3 }, 0, 2));
});
test(
  "actual native stat buttons update five points, fractional maxima and combat profiles after lost committed reply",
  { timeout: 30000 },
  async () => {
    const policy = readAddCommandSettings({
        MU_ADD_COMMAND_ENABLED: "0",
        MU_ADD_COMMAND_MIN_LEVEL: "400",
        MU_ADD_COMMAND_PRICE: "2000000000",
        MU_ADD_COMMAND_ONLY_GM: "1",
        MU_ADD_COMMAND_ONLY_VIP: "1",
      }),
      settings = readCharacterSettings({ MU_STARTING_LEVEL_UP_POINTS: "5", MU_STARTING_ZEN: "1000" }),
      f = await worldFixture({
        characterSettings: settings,
        addCommandSettings: policy,
        dropFirstStatAllocationReply: true,
      }),
      clients: any[] = [];
    try {
      const { NativeSession } = await source("/apps/desktop/session.ts"),
        { readBundledLoginProfile } = await source("/apps/desktop/bundled-login-profile.ts"),
        profile = await readBundledLoginProfile(clientRoot);
      async function connect(account: string, name: string, base: number, create = true) {
        const c = new NativeSession(
          { host: "127.0.0.1", port: f.csPort },
          profile,
          () => {},
          (s: string) => Buffer.from(s, "ascii"),
        );
        clients.push(c);
        await c.refresh();
        await c.chooseServer(0);
        await until(() => c.snapshot().phase === "login", "login missing");
        c.login(account, "TestPass");
        await until(() => c.snapshot().phase === "characters", "roster missing");
        if (create) {
          c.createCharacter(name, base);
          await until(() => c.snapshot().characters.some((h: any) => h.name === name), "creation missing");
        }
        c.chooseCharacter(0);
        await until(() => c.snapshot().phase === "selected", "entry missing");
        return c;
      }
      const wizard = await connect("Audio", "PointMage", 0),
        elf = await connect("Other", "PointElf", 2),
        serials = await f.db.withSchema("mu_runtime").table("item_serials").orderBy("serial");
      for (const [client, name] of [
        [wizard, "PointMage"],
        [elf, "PointElf"],
      ] as const) {
        const initial = client.snapshot().entry,
          packets: Buffer[] = [];
        const receive = client.receive.bind(client);
        client.receive = (p: Uint8Array, s: number | null) => {
          if (p[2] === 0xf3 && p[3] === 6) {
            assert.equal(s, null);
            packets.push(Buffer.from(p));
          }
          receive(p, s);
        };
        const actor = [...f.world.actors.values()].find((a) => a.hero.Name === name)!,
          before = f.world.combatProfile(actor)!;
        for (const [i, stat] of [0, 1, 2, 3, 3].entries()) {
          client.allocateStat(stat);
          await until(
            () => client.snapshot().statAllocation?.pending === false && client.snapshot().entry.points === 4 - i,
            "stat receipt missing",
          );
        }
        const row = await f.db("Character").where("Name", name).first(),
          entry = client.snapshot().entry;
        assert.equal(row.LevelUpPoint, 0);
        assert.equal(row.Money, 1000);
        assert.equal(row.Life, initial.life);
        assert.equal(row.Mana, initial.mana);
        assert.equal(entry.strength, initial.strength + 1);
        assert.equal(entry.agility, initial.agility + 1);
        assert.equal(entry.vitality, initial.vitality + 1);
        assert.equal(entry.energy, initial.energy + 2);
        assert.equal(row.Strength, actor.hero.Strength);
        assert.equal(packets.length, 5);
        if (name === "PointMage") {
          assert.equal(row.MaxLife, 61);
          assert.equal(row.MaxMana, 64);
          assert.ok(f.world.combatProfile(actor)!.magicMax > before.magicMax);
        } else {
          assert.equal(row.MaxLife, 82);
          assert.equal(row.MaxMana, 33);
          assert.equal(packets[3]!.readUInt16LE(6), 31);
        }
        assert.throws(() => client.allocateStat(0), /unavailable/);
      }
      const tries = f.statAllocationAttempts;
      assert.ok(tries.length >= 6);
      assert.deepEqual(tries[0], tries[1]);
      assert.deepEqual(await f.db.withSchema("mu_runtime").table("item_serials").orderBy("serial"), serials);
      wizard.switchCharacter();
      await until(() => wizard.snapshot().phase === "characters", "switch missing");
      wizard.chooseCharacter(0);
      await until(() => wizard.snapshot().phase === "selected", "reentry missing");
      assert.equal(wizard.snapshot().entry.points, 0);
      assert.equal(wizard.snapshot().entry.energy, 32);
      assert.equal(wizard.snapshot().entry.maxMana, 64);
      assert.equal(wizard.snapshot().entry.mana, 60);
    } finally {
      clients.forEach((c) => c.disconnect());
      await f.close();
    }
  },
);
