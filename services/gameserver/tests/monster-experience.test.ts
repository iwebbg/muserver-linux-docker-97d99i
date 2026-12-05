import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { monsterExperience, MonsterContributions } from "../src/monster-experience.ts";
import { buildMonsterExperienceReference } from "./monster-experience-reference.ts";
import type { Monster } from "../src/monsters.ts";
import type { Actor } from "../src/world.ts";
test("ordinary kill EXP and RNG consumption match actual source across800 cases", { timeout: 30000 }, async () => {
  const temp = await mkdtemp(join(tmpdir(), "mu-monster-exp-"));
  try {
    const binary = await buildMonsterExperienceReference(temp),
      inputs: string[] = [],
      expected: string[] = [];
    let seed = 9077;
    const random = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed >>> 17;
    };
    for (let i = 0; i < 800; i++) {
      const level = 1 + (random() % 400),
        monster = random() % 160,
        map = [0, 3, 8, 10, 11, 16][i % 6]!,
        hp = 1 + random() * 100,
        damage = 1 + random() * 100,
        rate = [0, 1, 400, 999][i % 4]!,
        raw = random();
      let draws = 0;
      const amount = monsterExperience(level, monster, map, damage, hp, rate, () => {
        draws++;
        return raw;
      });
      inputs.push([level, monster, map, damage, hp, rate, raw].join(" "));
      expected.push(`${amount} ${draws}`);
    }
    const run = spawnSync(binary, [], {
      input: `${inputs.length}\n${inputs.join("\n")}\n`,
      encoding: "utf8",
      timeout: 5000,
    });
    assert.equal(run.status, 0, run.stderr);
    assert.deepEqual(run.stdout.trim().split("\n"), expected);
    assert.equal(
      monsterExperience(1, 1, 0, 100, 100, 400, () => 0),
      800,
    );
    assert.equal(
      monsterExperience(1, 100, 0, 100, 100, 100000, () => 0),
      10000000,
    );
    assert.throws(() => monsterExperience(1, 10, 9, 10, 10, 400), /Unsupported/);
    assert.equal(
      monsterExperience(400, 100, 0, 10, 10, 400, () => 0),
      0,
      "negative signed cap cannot mint EXP",
    );
    assert.equal(
      monsterExperience(300, 1000, 0, 100, 100, 100000, () => 0),
      0,
      "overflowing reward refuses",
    );
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
});
test("contributions cap each player, preserve40 rows and prune20s/map/distance/epoch boundaries", () => {
  const monster = { x: 100, y: 100, map: 0, maxLife: 100 } as Monster,
    active = new Set<Actor>();
  const actors = Array.from(
    { length: 42 },
    (_, id) => ({ id, epoch: String(id), hero: { MapNumber: 0, MapPosX: 120, MapPosY: 80 } }) as Actor,
  );
  actors.forEach((a) => active.add(a));
  const ledger = new MonsterContributions(monster, (a) => active.has(a));
  ledger.hit(actors[0]!, 500, 0);
  assert.equal(ledger.eligible(20000)[0]!.damage, 100);
  for (let i = 1; i < 40; i++) ledger.hit(actors[i]!, 5, 0);
  ledger.hit(actors[40]!, 20, 20000);
  assert.equal(ledger.eligible(20000).length, 40);
  actors[1]!.hero.MapNumber = 3;
  actors[2]!.hero.MapPosX = 121;
  active.delete(actors[3]!);
  ledger.hit(actors[41]!, 200, 20001);
  assert.deepEqual(
    ledger.eligible(20001).map((r) => [r.actor.id, r.damage]),
    [[41, 100]],
  );
  assert.equal(ledger.eligible(40001).length, 1);
  assert.equal(ledger.eligible(40002).length, 0);
});
