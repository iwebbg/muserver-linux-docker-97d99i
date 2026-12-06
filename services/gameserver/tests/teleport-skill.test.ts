import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { World, type Actor } from "../src/world.ts";
import { readSkillDefinitions } from "../src/skills/definitions.ts";
import { readSimulationSettings } from "../src/config/simulation.ts";
import { spellVitals } from "../src/spell-cost.ts";
import { characterTemplate } from "../../dataserver/src/character-template.ts";
import { worldFixture, source, clientRoot, until } from "./world-fixture.ts";
import { auditItemLocations } from "../../dataserver/src/items/audit.ts";
const skills = await readSkillDefinitions();
function actor(id: number, name: string, learned = true, x = 100, y = 100, map = 0) {
  const base = characterTemplate(0)!,
    packets: Buffer[] = [],
    magic = Buffer.from(base.MagicList);
  if (learned) magic.set([6, 0, 0], 3);
  const a: Actor & { packets: Buffer[]; costs: number } = {
    id,
    account: name,
    epoch: randomUUID(),
    revision: 0,
    visible: new Set(),
    send: (p) => {
      packets.push(Buffer.from(p));
    },
    disconnect() {},
    awardExperience() {},
    packets,
    costs: 0,
    hero: {
      ...base,
      Name: name,
      Class: 0,
      cLevel: 50,
      LevelUpPoint: 0,
      Experience: 0,
      Money: 0,
      PkLevel: 3,
      CtlCode: 0,
      DbVersion: 1,
      MapNumber: map,
      MapPosX: x,
      MapPosY: y,
      MapDir: 3,
      Mana: 100,
      MaxMana: 100,
      Inventory: Buffer.alloc(760, 255).toString("hex"),
      MagicList: magic.toString("hex"),
      Quest: "ff".repeat(50),
    },
  };
  a.spellCost = async (cost) => {
    a.costs++;
    const r = spellVitals(
      { ...a.hero, MagicList: Buffer.from(a.hero.MagicList, "hex") },
      a.ability ?? 0,
      skills.get(cost.skill)!,
    );
    a.hero.Mana = r.Mana;
    a.ability = r.Ability;
    return r.ok;
  };
  return a;
}
function fixture() {
  const terrain = new Map([[0, Buffer.alloc(65536)]]);
  return {
    terrain,
    world: new World(
      terrain,
      () => 0,
      undefined,
      readSimulationSettings({ MU_MONSTER_AI_ENABLED: "0" }),
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      skills,
    ),
  };
}
const hex = (packets: Buffer[], code: number) => packets.filter((p) => p[2] === code).map((p) => p.toString("hex"));
test("Teleport moves after the durable cost, animates at the old viewport and rebuilds both viewports", async () => {
  const f = fixture(),
    a = actor(4800, "Caster"),
    near = actor(4801, "Near", true, 104, 100),
    far = actor(4802, "Far", true, 108, 100);
  [a, near, far].forEach((x) => f.world.add(x));
  a.packets.length = near.packets.length = far.packets.length = 0;
  await f.world.teleportSkill(a, 108, 104);
  assert.deepEqual(hex(a.packets, 0x19), ["c10819" + "06" + "12c0" + "12c0"]);
  assert.deepEqual(hex(near.packets, 0x19), ["c10819" + "06" + "12c0" + "12c0"]);
  assert.deepEqual([a.hero.MapPosX, a.hero.MapPosY], [108, 104]);
  assert.equal(a.hero.Mana, 70);
  assert.equal(a.costs, 1);
  assert.equal(a.revision, 1);
  assert.ok(a.visible.has(4802) && far.visible.has(4800), "destination peers appear");
  assert.ok(near.visible.has(4800), "Near stays inside the 15-tile view");
  assert.deepEqual(hex(a.packets, 0x27).length, 1, "the owner receives the committed MP/AG");
});
test("Teleport refusals follow gObjCheckTeleportArea before learning and cost", async () => {
  const f = fixture(),
    a = actor(4800, "Refused");
  f.world.add(a);
  f.terrain.get(0)![100 * 256 + 105] = 4;
  f.terrain.get(0)![100 * 256 + 106] = 1;
  const old = "c108" + "1c" + "00" + "00" + "64" + "64" + "03";
  for (const [x, y] of [
    [109, 100],
    [91, 100],
    [100, 109],
    [100, 91],
    [105, 100],
    [106, 100],
  ] as [number, number][]) {
    a.packets.length = 0;
    await f.world.teleportSkill(a, x, y);
    assert.deepEqual(hex(a.packets, 0x1c), [old], `${x},${y}`);
    assert.equal(a.costs, 0);
  }
  f.terrain.get(0)![100 * 256 + 100] = 1;
  a.packets.length = 0;
  await f.world.teleportSkill(a, 101, 100);
  assert.deepEqual(hex(a.packets, 0x1c), [old], "caster in a safe zone");
  assert.deepEqual([a.hero.MapPosX, a.hero.MapPosY, a.hero.Mana], [100, 100, 100]);
});
test("Teleport is silent when unlearned, sends only MP when unaffordable and spends once on stale completion", async () => {
  const f = fixture(),
    unlearned = actor(4800, "Unlearned", false),
    poor = actor(4801, "Poor", true, 120, 120),
    stale = actor(4802, "Stale", true, 140, 140);
  poor.hero.Mana = 29;
  [unlearned, poor, stale].forEach((x) => f.world.add(x));
  unlearned.packets.length = poor.packets.length = 0;
  await f.world.teleportSkill(unlearned, 101, 100);
  assert.equal(unlearned.costs + unlearned.packets.length, 0);
  await f.world.teleportSkill(poor, 121, 120);
  assert.equal(poor.costs, 0);
  assert.deepEqual(
    poor.packets.map((p) => p[2]),
    [0x27],
  );
  assert.deepEqual([poor.hero.MapPosX, poor.hero.MapPosY], [120, 120]);
  let release!: () => void;
  const gate = new Promise<void>((yes) => {
    release = yes;
  });
  const charge = stale.spellCost!;
  stale.spellCost = async (cost) => {
    await gate;
    return charge(cost);
  };
  const cast = f.world.teleportSkill(stale, 141, 140);
  f.world.remove(stale);
  release();
  await cast;
  assert.deepEqual([stale.hero.MapPosX, stale.hero.MapPosY], [140, 140]);
  assert.equal(stale.costs, 1);
  assert.equal(stale.hero.Mana, 70);
});
test(
  "encrypted Teleport request is paid once after a lost reply, shown to peers and persisted; refusal returns encrypted old coordinates",
  { timeout: 30000 },
  async () => {
    const terrain = new Map([[0, Buffer.alloc(65536)]]),
      world = new World(
        terrain,
        undefined,
        undefined,
        readSimulationSettings({ MU_MONSTER_AI_ENABLED: "0" }),
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        skills,
      ),
      f = await worldFixture({ world, dropSpellCostReplies: 1 }),
      clients: any[] = [];
    try {
      const { NativeSession } = await source("/apps/desktop/session.ts"),
        { readBundledLoginProfile } = await source("/apps/desktop/bundled-login-profile.ts"),
        { teleportRequest, decodeTeleportDestination } = await source("/packages/protocol/src/teleport.ts"),
        profile = await readBundledLoginProfile(clientRoot),
        connect = async (account: string, name: string, x: number, y: number, create = true) => {
          const c = new NativeSession(
            { host: "127.0.0.1", port: f.csPort },
            profile,
            () => {},
            (s: string) => Buffer.from(s, "ascii"),
            undefined,
            undefined,
            terrain.get(0),
          );
          clients.push(c);
          const rows: { p: Buffer; s: number | null }[] = [],
            recv = c.receive.bind(c);
          c.receive = (p: Uint8Array, s: number | null) => {
            rows.push({ p: Buffer.from(p), s });
            recv(p, s);
          };
          await c.refresh();
          await c.chooseServer(0);
          await until(() => c.snapshot().phase === "login", "login missing");
          c.login(account, "TestPass");
          await until(() => c.snapshot().phase === "characters", "roster missing");
          if (create) {
            c.createCharacter(name, 0);
            await until(() => c.snapshot().characters.length === 1, "create missing");
            await f
              .db("Character")
              .where("Name", name)
              .update({
                MapNumber: 0,
                MapPosX: x,
                MapPosY: y,
                MagicList: Buffer.from([6, 0, 0, ...Array(57).fill(255)]),
                Mana: 100,
                MaxMana: 100,
              });
          }
          c.chooseCharacter(0);
          await until(() => c.snapshot().phase === "selected" && c.snapshot().inventory !== null, name + " missing");
          return { c, rows };
        },
        observer = await connect("Other", "Watcher", 112, 100),
        caster = await connect("Audio", "TeleHero", 100, 100);
      const send = (x: number, y: number) => {
        caster.c.send(teleportRequest(x, y, caster.c.outgoingSequence, profile));
        caster.c.outgoingSequence = (caster.c.outgoingSequence + 1) & 255;
      };
      send(104, 100);
      await until(() => caster.c.snapshot().entry.mana === 70, "Teleport MP commit missing");
      assert.equal(f.spellCostAttempts.length, 2);
      assert.deepEqual(f.spellCostAttempts[0], f.spellCostAttempts[1]);
      const animation = caster.rows.filter(({ p }) => p[2] === 0x19).at(-1)!;
      assert.equal(animation.p[3], 6);
      assert.ok(Number.isInteger(animation.s), "cast19 is encrypted");
      assert.equal([...world.actors.values()].find((a) => a.hero.Name === "TeleHero")!.hero.MapPosX, 104);
      send(150, 100);
      await until(() => caster.rows.some(({ p }) => p[2] === 0x1c), "refusal missing");
      const refused = caster.rows.find(({ p }) => p[2] === 0x1c)!;
      assert.ok(Number.isInteger(refused.s), "refusal is encrypted");
      assert.deepEqual(decodeTeleportDestination(refused.p, { sequence: refused.s }), {
        kind: "teleport-destination",
        map: 0,
        x: 104,
        y: 100,
        direction: 0,
      });
      assert.equal(caster.c.snapshot().entry.mana, 70, "refusal is free");
      caster.c.disconnect();
      await until(() => ![...world.actors.values()].some((a) => a.hero.Name === "TeleHero"), "leave missing");
      const row = await f.db("Character").where("Name", "TeleHero").first();
      assert.deepEqual([row.MapNumber, row.MapPosX, row.MapPosY, row.Mana], [0, 104, 100, 70]);
      assert.equal((await auditItemLocations(f.db)).ok, true);
    } finally {
      clients.forEach((c) => c.disconnect());
      await f.close();
    }
  },
);
