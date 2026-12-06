import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { learnScroll, scrollFingerprint } from "../src/skills/learning.ts";
import {
  learnScroll as dataLearn,
  scrollFingerprint as dataFingerprint,
} from "../../dataserver/src/skills/learning.ts";
import { readSkillDefinitions, skillRequiredEnergy, skillClasses } from "../src/skills/definitions.ts";
import { readItemDefinitions } from "../src/items/definitions.ts";
import { scrollReply } from "../src/scroll.ts";
import { characterTemplate } from "../../dataserver/src/character-template.ts";
import type { Hero } from "../src/character-packets.ts";
import { buildScrollReference } from "./scroll-reference.ts";
import { source } from "./world-fixture.ts";
const items = await readItemDefinitions("config/items"),
  skills = await readSkillDefinitions();
function hero(definition = 483): Hero {
  const bytes = Buffer.alloc(760, 255),
    magic = Buffer.alloc(60, 255);
  Buffer.from([definition & 255, 0, 0, 0, 0, 0x11, 0x22, 128, 17, 29]).copy(bytes, 120);
  magic.set([17, 0, 0]);
  return {
    ...characterTemplate(0)!,
    Name: "ScrollHero",
    cLevel: 1,
    LevelUpPoint: 0,
    Experience: 0,
    Money: 0,
    PkLevel: 3,
    CtlCode: 0,
    DbVersion: 1,
    MapNumber: 0,
    MapPosX: 182,
    MapPosY: 128,
    MapDir: 3,
    Inventory: bytes.toString("hex"),
    MagicList: magic.toString("hex"),
    Energy: 104,
    Quest: "ff".repeat(50),
  } as Hero;
}
test(
  "literal scroll item-use/magic-add/mapping/WORD requirement bodies match class, energy, slot and custom table boundaries",
  { timeout: 30000 },
  async () => {
    const directory = await mkdtemp(join(tmpdir(), "mu-scroll-source-"));
    try {
      const binary = await buildScrollReference(directory),
        input: number[][] = [],
        expected: number[][] = [];
      for (const definition of [480, 481, 482, 483, 484, 485, 486, 487, 488, 489, 490, 492, 493])
        for (const Class of [0, 1, 16, 17, 32, 33, 48])
          for (const delta of [-1, 0, 1])
            for (let mode = 0; mode < 8; mode++) {
              const original = skills.get(definition - 479)!,
                skill = { ...original, ...(mode === 7 ? { energyRate: 2147483647 } : {}) },
                item = {
                  ...items.get(definition)!,
                  ...(mode === 4
                    ? { strength: 100, agility: 100 }
                    : mode === 5
                      ? { strength: 2147483647, agility: 2147483647, level: 2147483647 }
                      : mode === 6
                        ? { classes: [2, 1, 1, 1] }
                        : {}),
                },
                h = {
                  ...hero(definition),
                  Class,
                  Energy: Math.max(0, skillRequiredEnergy(skill) + delta),
                  Strength: mode === 4 ? 1 : 100,
                  Dexterity: 100,
                },
                magic = Buffer.from(h.MagicList, "hex");
              if (mode === 1) magic.set([skill.id, 0, 0], 3);
              if (mode === 2 || mode === 3) for (let i = 0; i < 20; i++) magic.set([100 + i, 0, 0], i * 3);
              if (mode === 3) magic.set([255, 255, 255], 19 * 3);
              h.MagicList = magic.toString("hex");
              const result = learnScroll(h, 12, item, skill),
                ds = dataLearn(h, 12, item, skill);
              assert.deepEqual(ds, result);
              assert.equal(dataFingerprint(item, skill), scrollFingerprint(item, skill));
              const requirement = (factor: number) =>
                factor ? (Math.trunc(Math.imul(factor, item.level) / 100) * 3 + 20) & 65535 : 0;
              input.push([
                definition,
                Class,
                h.Energy,
                h.Strength,
                h.Dexterity,
                item.level,
                item.strength,
                item.agility,
                skillRequiredEnergy(skill),
                ...item.classes,
                ...skillClasses.map((k) => skill.classRequirements[k]),
                ...Array.from({ length: 20 }, (_, i) => magic[i * 3]!),
              ]);
              expected.push([
                result.skillSlot ?? -1,
                result.skill ?? -1,
                result.ok ? 12 : result.refill ? -1 : 255,
                +result.refill,
                requirement(item.strength),
                requirement(item.agility),
              ]);
            }
      const out = spawnSync(binary, [], {
        input: input.length + "\n" + input.map((row) => row.join(" ")).join("\n") + "\n",
        encoding: "utf8",
        timeout: 10000,
      });
      assert.equal(out.status, 0, out.stderr);
      assert.deepEqual(
        out.stdout
          .trim()
          .split("\n")
          .map((line) => line.split(" ").map(Number)),
        expected,
      );
      assert.equal(expected.length, 2184);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  },
);
test("learning emits exact source FE skill insertion before item deletion, validates replies and preserves every unrelated byte", async () => {
  const h = hero(),
    item = items.get(483)!,
    skill = skills.get(4)!,
    result = learnScroll(h, 12, item, skill),
    reply = scrollReply(h, { ...result, revision: 1 }, 0, 12, item, skill),
    { applySkillList } = await source("/packages/protocol/src/skills.ts");
  assert.equal(result.ok, true);
  assert.deepEqual(
    reply.packets.map((p) => p.toString("hex")),
    ["c108f311fe010400", "c105280c01"],
  );
  assert.deepEqual(applySkillList([{ slot: 0, definition: 17, opaque: 1 }], reply.packets[0]), [
    { slot: 0, definition: 17, opaque: 1 },
    { slot: 1, definition: 4, opaque: 0 },
  ]);
  const bytes = Buffer.from(h.Inventory, "hex"),
    magic = Buffer.from(h.MagicList, "hex");
  bytes.fill(255, 120, 130);
  magic.set([4, 0, 0], 3);
  assert.deepEqual(reply.next, { ...h, Inventory: bytes.toString("hex"), MagicList: magic.toString("hex") });
  for (const patch of [
    { ok: false },
    { revision: 2 },
    { MagicList: h.MagicList },
    { Inventory: h.Inventory },
    { skillSlot: 2 },
    { skill: 11 },
    { refill: true },
    { reason: "other" },
  ])
    assert.throws(() => scrollReply(h, { ...result, revision: 1, ...patch }, 0, 12, item, skill));
  for (const bad of [{ Life: 0 }, { Energy: 0 }, { Class: 16 }]) {
    const edited = { ...h, ...bad },
      failure = learnScroll(edited, 12, item, skill),
      refused = scrollReply(edited, { ...failure, revision: 0 }, 0, 12, item, skill);
    assert.equal(failure.ok, false);
    assert.equal(refused.next.Inventory, h.Inventory);
    assert.equal(refused.next.MagicList, h.MagicList);
    assert.equal(refused.packets[0]!.toString("hex"), bad.Life === 0 ? "c10726fd000000" : "c10528ff01");
  }
  for (const offset of [1, 7]) {
    const bytes = Buffer.from(h.Inventory, "hex");
    bytes[120 + offset]! |= 1;
    assert.equal(learnScroll({ ...h, Inventory: bytes.toString("hex") }, 12, item, skill).reason, "unsupported_scroll");
  }
  assert.equal(learnScroll(h, 0, item, skill).ok, false);
});
