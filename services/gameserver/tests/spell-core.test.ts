import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import {
  readSkillDefinitions,
  parseSkillDefinitions,
  skillClassAllowed,
  skillRequiredEnergy,
  skillClasses,
} from "../src/skills/definitions.ts";
import { readSkillDefinitions as dataSkills } from "../../dataserver/src/skills/definitions.ts";
import { spellVitals, remainingSpellResources } from "../src/spell-cost.ts";
import {
  spellVitals as dataVitals,
  remainingSpellResources as dataResources,
} from "../../dataserver/src/spell-cost.ts";
import {
  spellAttack,
  spellAnimationPacket,
  resolveSpellHit,
  resistanceEffect,
  coldEffect,
  poisonEffect,
} from "../src/spell-combat.ts";
import { readItemDefinitions } from "../src/items/definitions.ts";
import { deriveCombatProfile } from "../src/combat-profile.ts";
import { readCombatSettings } from "../src/config/combat.ts";
import { characterTemplate } from "../../dataserver/src/character-template.ts";
import type { Hero } from "../src/character-packets.ts";
import { buildSpellReference } from "./spell-reference.ts";
import { source } from "./world-fixture.ts";
const skills = await readSkillDefinitions(),
  items = await readItemDefinitions("config/items");
function hero(Class = 0): Hero {
  const base = characterTemplate(Class)!;
  return {
    ...base,
    Name: "SpellHero",
    Class,
    cLevel: 1,
    LevelUpPoint: 0,
    Experience: 0,
    Money: 0,
    PkLevel: 3,
    CtlCode: 0,
    DbVersion: 1,
    MapNumber: 0,
    MapPosX: 100,
    MapPosY: 100,
    MapDir: 0,
    Inventory: Buffer.alloc(760, 255).toString("hex"),
    MagicList: base.MagicList.toString("hex"),
    Quest: "ff".repeat(50),
  };
}
test("45 named skill rows preserve DarksTeam source fields with independent frozen service readers", async () => {
  assert.equal(skills.size, 45);
  assert.deepEqual([...skills], [...(await dataSkills())]);
  const text = await readFile("/home/zdev/Downloads/muserver 97d+99i/Data/lang/kor/skill(Kor).txt", "utf8"),
    expected = text
      .split(/\r?\n/)
      .map((line) => line.split("//")[0]!.trim())
      .filter(Boolean)
      .map((line) => {
        const m = /^(\d+)\s+"([^"\r\n]+)"\s+([\d\s]+)$/.exec(line)!;
        return [Number(m[1]), m[2], ...m[3]!.trim().split(/\s+/).map(Number)];
      });
  assert.deepEqual(
    [...skills.values()].map((s) => [
      s.id,
      s.name,
      s.requiredLevel,
      s.damage,
      s.mana,
      s.abilityCost,
      s.range,
      s.energyRate,
      ...skillClasses.map((k) => s.classRequirements[k]),
    ]),
    expected,
  );
  const document = JSON.parse(await readFile("config/skills/Skill.json", "utf8"));
  document._comment = "Changed";
  document.skills[0]._comment = "Only a label";
  assert.deepEqual([...parseSkillDefinitions(document)], [...skills]);
  assert.ok(Object.isFrozen(skills.get(17)));
  assert.ok(Object.isFrozen(skills.get(17)!.classRequirements));
  for (const patch of [
    { id: 255 },
    { mana: 65536 },
    { abilityCost: -1 },
    { range: 256 },
    { damage: 1431655766 },
    { requiredLevel: 256 },
    { energyRate: NaN },
    { classRequirements: { wizard: 3, knight: 0, elf: 0, gladiator: 1 } },
    { name: "\n" },
    { typo: 1 },
  ])
    assert.throws(
      () => parseSkillDefinitions({ ...document, skills: [{ ...document.skills[0], ...patch }] }),
      /Skill.json/,
    );
  assert.throws(() => parseSkillDefinitions({ ...document, skills: [document.skills[0], document.skills[0]] }));
});
test("targeted C3/19 request and encrypted-result template match unchanged native decoders", async () => {
  const { decodeSkillCast } = await source("/packages/protocol/src/skill-cast.ts"),
    packet = spellAnimationPacket(17, 4800, 512);
  assert.equal(packet.toString("hex"), "c108191112c08200");
  assert.deepEqual(decodeSkillCast(packet), { definition: 17, caster: 4800, target: 512, success: true });
  assert.deepEqual(spellAttack(Buffer.from("c10619110200", "hex"), 0xc3), { skill: 17, target: 512 });
  assert.deepEqual(spellAttack(Buffer.from("c10619070200", "hex"), 0xc3), { skill: 7, target: 512 });
  assert.deepEqual(spellAttack(Buffer.from("c10619010200", "hex"), 0xc3), { skill: 1, target: 512 });
  for (const success of [true, false])
    assert.deepEqual(decodeSkillCast(spellAnimationPacket(1, 4800, 512, success)), {
      definition: 1,
      caster: 4800,
      target: 512,
      success,
    });
  for (const success of [true, false])
    assert.deepEqual(decodeSkillCast(spellAnimationPacket(7, 4800, 512, success)), {
      definition: 7,
      caster: 4800,
      target: 512,
      success,
    });
  for (const p of ["c10619110200", "c1071911020000", "c10619160200", "c1061911ffff"])
    if (p !== "c10619110200") assert.throws(() => spellAttack(Buffer.from(p, "hex"), 0xc3));
  assert.throws(() => spellAttack(Buffer.from("c10619110200", "hex"), 0xc1));
});
test(
  "actual skill Set/class/MP/AG bodies match all45 rows across seven classes and boundary resources",
  { timeout: 30000 },
  async () => {
    const temp = await mkdtemp(join(tmpdir(), "mu-spell-cost-"));
    try {
      const binary = await buildSpellReference(temp, "cost"),
        inputs: string[] = [],
        expected: number[][] = [];
      for (const s of skills.values())
        for (const Class of [0, 1, 16, 17, 32, 33, 48])
          for (const mana of [0, s.mana, 100.75]) {
            const ability = s.id % 2 === 0 ? s.abilityCost : 65535,
              resources = remainingSpellResources(mana, ability, s);
            assert.deepEqual(resources, dataResources(mana, ability, s));
            inputs.push(
              [
                s.id,
                s.damage,
                s.requiredLevel,
                s.mana,
                s.abilityCost,
                s.range,
                s.energyRate,
                ...skillClasses.map((k) => s.classRequirements[k]),
                Class >> 4,
                Class & 1,
                mana,
                ability,
              ].join(" "),
            );
            expected.push([
              s.damage,
              s.damage + Math.trunc(s.damage / 2),
              skillRequiredEnergy(s),
              Number(skillClassAllowed(s, Class)),
              resources.Mana,
              resources.Ability,
            ]);
          }
      const run = spawnSync(binary, [], {
        input: [inputs.length, ...inputs].join("\n") + "\n",
        encoding: "utf8",
        timeout: 5000,
      });
      assert.equal(run.status, 0, run.stderr || String(run.error));
      assert.deepEqual(
        run.stdout
          .trim()
          .split("\n")
          .map((line) => line.split(" ").map(Number)),
        expected,
      );
      const h = hero(),
        caster = { ...h, MagicList: Buffer.from(h.MagicList, "hex") },
        energy = skills.get(17)!;
      assert.deepEqual(spellVitals(caster, 10, energy), { ok: true, reason: null, Mana: 59, Ability: 10 });
      assert.deepEqual(dataVitals(caster, 10, energy), spellVitals(caster, 10, energy));
      assert.equal(spellVitals({ ...caster, Mana: 0 }, 10, energy).reason, "not_enough_mana");
      assert.equal(spellVitals({ ...caster, MagicList: Buffer.alloc(60, 255) }, 10, energy).reason, "unowned_skill");
      assert.equal(spellVitals({ ...caster, Class: 16 }, 10, energy).reason, "unsupported_spell_class");
      assert.equal(spellVitals({ ...caster, Life: 0 }, 10, energy).reason, "dead_character");
      for (const mana of [NaN, -1, 2147483647]) assert.throws(() => remainingSpellResources(mana, 10, energy));
    } finally {
      await rm(temp, { recursive: true, force: true });
    }
  },
);
for (const mode of ["damage", "lightning", "ice", "poison"] as const)
  test(
    `${mode} hits preserve resistance/damage/critical RNG order and staff durability across1200 actual-source states`,
    { timeout: 30000 },
    async () => {
      const temp = await mkdtemp(join(tmpdir(), "mu-spell-damage-"));
      try {
        const binary = await buildSpellReference(temp, mode),
          inputs: string[] = [],
          expected: string[] = [];
        let seed = 38117;
        const roll = () => {
          seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
          return seed >>> 17;
        };
        for (let i = 0; i < 1200; i++) {
          const h = hero(i % 3 === 0 ? 48 : 0);
          h.cLevel = 1 + (roll() % 400);
          h.Strength = 18 + (roll() % 2000);
          h.Dexterity = roll() % 1000;
          h.Energy = roll() % 30000;
          if (i % 5 !== 0) {
            const id = 160 + (roll() % 10),
              d = items.get(id);
            if (d) {
              const bytes = Buffer.from(h.Inventory, "hex"),
                lv = roll() % 12;
              bytes.set([id, (lv << 3) | (i % 2 ? 4 : 0), [0, 1, 5, 15, 100][i % 5]!, 0, 0, 0, 0, 0, 0, 0], 0);
              h.Inventory = bytes.toString("hex");
            }
          }
          const profile = deriveCombatProfile(h, items, readCombatSettings())!;
          assert.ok(profile);
          const staff = profile.items[0],
            skill = skills.get(
              mode === "ice" ? 7 : mode === "poison" ? 1 : [1, 2, 3, 4, 5, 7, 8, 9, 10, 11, 13, 14, 17][i % 13]!,
            )!,
            target = { defense: roll() % 3000, blocking: i % 3 === 0 ? profile.attackRate + 100 : roll() % 300 },
            randoms = Array.from({ length: 16 }, roll);
          let at = 0;
          const resistance = i % 4 === 0 ? 0 : i % 256,
            active = i % 3 === 0,
            success =
              mode === "poison"
                ? poisonEffect(resistance, active, () => randoms[at++]!)
                : mode === "ice"
                  ? coldEffect(resistance, active, () => randoms[at++]!)
                  : mode !== "lightning" || skill.id !== 3 || resistanceEffect(resistance, () => randoms[at++]!),
            hit = resolveSpellHit(profile, h.cLevel, skill, target, () => randoms[at++]!);
          inputs.push(
            [
              ...(mode === "ice" || mode === "poison"
                ? [resistance, +active]
                : mode === "lightning"
                  ? [resistance]
                  : []),
              h.cLevel,
              h.Strength,
              h.Dexterity,
              h.Class >> 4,
              profile.magicMin,
              profile.magicMax,
              profile.criticalPercent,
              target.defense,
              target.blocking,
              staff?.definition ?? -1,
              staff?.magic ?? 0,
              staff?.level ?? 0,
              staff?.durabilityLoss ?? 0,
              skill.id,
              skill.damage,
              ...randoms,
            ].join(" "),
          );
          expected.push(
            [
              hit.damage,
              hit.flags,
              Number(hit.wearWeapon),
              at,
              ...(mode === "poison"
                ? [+success, active || success ? 20 : 0, active || success ? 1 : 0]
                : mode === "ice"
                  ? [+success, active || success ? 10 : 0, active || success ? 2 : 0]
                  : mode === "lightning"
                    ? [+success, +(skill.id === 3 && success)]
                    : []),
            ].join(" "),
          );
        }
        const run = spawnSync(binary, [], {
          input: [inputs.length, ...inputs].join("\n") + "\n",
          encoding: "utf8",
          timeout: 5000,
        });
        assert.equal(run.status, 0, run.stderr || String(run.error));
        assert.deepEqual(run.stdout.trim().split("\n"), expected);
      } finally {
        await rm(temp, { recursive: true, force: true });
      }
    },
  );

test(
  "actual UseSkill restores captured MP/AG after RunningSkill refills them, including fractional and refused costs",
  { timeout: 30000 },
  async () => {
    const temp = await mkdtemp(join(tmpdir(), "mu-spell-flow-"));
    try {
      const binary = await buildSpellReference(temp, "flow"),
        inputs: string[] = [],
        expected: number[][] = [];
      for (const mana of [0, 1, 1.75, 100.9, 65535])
        for (const ability of [0, 10, 65535])
          for (const cost of [0, 1, 3, 12, 65535])
            for (const ag of [0, 1, 24]) {
              const remaining = remainingSpellResources(mana, ability, { mana: cost, abilityCost: ag }),
                accepted = remaining.Mana >= 0 && remaining.Ability >= 0;
              inputs.push([mana, ability, cost, ag].join(" "));
              expected.push(
                accepted
                  ? [remaining.Mana, remaining.Ability, 17, 0, remaining.Mana & 65535, remaining.Ability, 1]
                  : [Math.fround(mana), ability, 255, 5, -99, -99, 0],
              );
            }
      const run = spawnSync(binary, [], {
        input: [inputs.length, ...inputs].join("\n") + "\n",
        encoding: "utf8",
        timeout: 5000,
      });
      assert.equal(run.status, 0, run.stderr || String(run.error));
      const actual = run.stdout
        .trim()
        .split("\n")
        .map((line) => line.split(" ").map(Number));
      for (const [i, row] of actual.entries()) {
        assert.equal(row.length, 7);
        assert.ok(Math.abs(row[0]! - expected[i]![0]!) < 0.000001, inputs[i]);
        assert.deepEqual(row.slice(1), expected[i]!.slice(1), inputs[i]);
      }
    } finally {
      await rm(temp, { recursive: true, force: true });
    }
  },
);
