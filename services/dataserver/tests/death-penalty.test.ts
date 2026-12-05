import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { ordinaryDeathPenalty } from "../src/death-penalty.ts";
import { experienceThreshold } from "../src/experience.ts";
import { ordinaryDeathItem } from "../../gameserver/src/death-item.ts";
import { ordinaryDeathItem as dataChoice } from "../src/death-selection.ts";
import { ordinaryDeathPenalty as gamePenalty } from "../../gameserver/src/death-penalty.ts";
import { buildDeathReference } from "./death-reference.ts";
test("ordinary death financial boundaries preserve divide-first Zen, level200 and signed experience floor", () => {
  const hero = { cLevel: 99, PkLevel: 3, Experience: experienceThreshold(99), Money: 199 };
  assert.equal(ordinaryDeathPenalty(hero, 299).moneyLoss, 1);
  assert.equal(ordinaryDeathPenalty(hero, 299).warehouseLoss, 2);
  assert.equal(ordinaryDeathPenalty({ ...hero, cLevel: 100 }, 299).moneyLoss, 2);
  const zero = ordinaryDeathPenalty({ ...hero, cLevel: 200 }, 299);
  assert.equal(zero.moneyLoss, 0);
  assert.equal(zero.warehouseLoss, 0);
  assert.equal(ordinaryDeathPenalty({ ...hero, cLevel: 201 }, 299).moneyLoss, 3);
  assert.equal(ordinaryDeathPenalty({ ...hero, cLevel: 5 }).experienceLoss, 0);
  assert.equal(ordinaryDeathPenalty({ ...hero, Experience: 0 }).Experience, experienceThreshold(98));
  assert.equal(ordinaryDeathPenalty({ ...hero, PkLevel: 255 }).experienceRate, 2);
  for (const edit of [{ cLevel: 0 }, { cLevel: 401 }, { PkLevel: NaN }, { Money: -1 }, { Experience: 0x100000000 }])
    assert.throws(() => ordinaryDeathPenalty({ ...hero, ...edit }));
  assert.throws(() => ordinaryDeathPenalty(hero, -1));
});
test("normal death RNG keeps repeats,24 worn then64 bag attempts and can-touch draw ordering", () => {
  let calls = 0;
  const attempted: number[] = [];
  const refused = ordinaryDeathItem(
    4,
    true,
    () => true,
    (s) => {
      attempted.push(s);
      return false;
    },
    () => {
      calls++;
      return 0;
    },
  );
  assert.equal(calls, 89);
  assert.equal(refused.slot, null);
  assert.deepEqual(attempted, [...Array(24).fill(0), ...Array(64).fill(12)]);
  calls = 0;
  assert.equal(
    ordinaryDeathItem(
      6,
      false,
      () => true,
      () => true,
      () => {
        calls++;
        return 0;
      },
    ).slot,
    null,
  );
  assert.equal(calls, 1);
  assert.equal(
    ordinaryDeathItem(
      4,
      true,
      () => true,
      () => true,
      () => 0,
    ).slot,
    0,
  );
  assert.equal(
    ordinaryDeathItem(
      3,
      true,
      () => true,
      () => true,
      () => 0,
    ).slot,
    12,
  );
  for (const value of [-1, 32768, NaN])
    assert.throws(() =>
      ordinaryDeathItem(
        3,
        true,
        () => true,
        () => true,
        () => value,
      ),
    );
});
test(
  "financial loss and drop selection match2000 complete compiled gObjUserDie ordinary monster cases",
  { timeout: 30000 },
  async () => {
    const dir = await mkdtemp(join(tmpdir(), "mu-death-reference-"));
    try {
      const binary = await buildDeathReference(dir),
        levels = [1, 5, 6, 99, 100, 150, 151, 199, 200, 201, 220, 221, 255, 256, 299, 300, 349, 350, 375, 400],
        pks = [0, 1, 2, 3, 4, 5, 6, 7, 127, 128, 255, 256, 259];
      let seed = 97;
      const next = () => {
        seed = (Math.imul(seed, 214013) + 2531011) >>> 0;
        return (seed >>> 16) & 32767;
      };
      const cases = Array.from({ length: 2000 }, (_, i) => {
        const level = levels[i % levels.length]!,
          pk = pks[Math.floor(i / levels.length) % pks.length]!,
          draws = Array.from({ length: 100 }, next),
          cells = Array.from({ length: 76 }, () => String(next() % 3)).join(""),
          experience =
            i % 3 === 0 ? experienceThreshold(level) : i % 3 === 1 ? 0 : ((next() << 17) | (next() << 2)) >>> 0;
        if (i % 2 === 0) draws[0] = 0;
        return {
          level,
          pk,
          draws,
          cells,
          experience,
          money: i % 3 === 0 ? 2147483647 : next() * 5000 + 99,
          vault: i % 4 === 0 ? 0 : next() * 4000 + 99,
          touch: i % 7 !== 0,
          capacity: i % 5 !== 0,
        };
      });
      const input =
          cases.length +
          "\n" +
          cases
            .map((c) =>
              [
                c.level,
                c.pk,
                c.experience,
                c.money,
                c.vault,
                Number(c.touch),
                Number(c.capacity),
                c.cells,
                ...c.draws,
              ].join(" "),
            )
            .join("\n") +
          "\n",
        run = spawnSync(binary, [], { input, encoding: "utf8", timeout: 15000, maxBuffer: 4 * 1024 * 1024 });
      assert.equal(run.status, 0, run.stderr);
      const lines = run.stdout.trim().split("\n");
      assert.equal(lines.length, cases.length);
      cases.forEach((c, i) => {
        let at = 0;
        const chosen = ordinaryDeathItem(
            c.pk,
            c.touch,
            (s) => c.cells[s] !== "0",
            (s) => c.capacity && c.cells[s] === "2",
            () => c.draws[at++]!,
          ),
          money = ordinaryDeathPenalty(
            { cLevel: c.level, PkLevel: c.pk, Experience: c.experience, Money: c.money },
            c.vault,
          ),
          expected = [
            money.Experience,
            money.Money,
            money.WarehouseMoney,
            at,
            chosen.slot ?? -1,
            chosen.attempts.length,
            ...chosen.attempts,
          ];
        assert.deepEqual(lines[i]!.split(" ").map(Number), expected, `source case${i} level${c.level}/PK${c.pk}`);
        let dataAt = 0;
        assert.deepEqual(
          dataChoice(
            c.pk,
            c.touch,
            (s) => c.cells[s] !== "0",
            (s) => c.capacity && c.cells[s] === "2",
            () => c.draws[dataAt++]!,
          ),
          chosen,
        );
        assert.equal(dataAt, at);
        assert.deepEqual(
          gamePenalty({ cLevel: c.level, PkLevel: c.pk, Experience: c.experience, Money: c.money }, c.vault),
          money,
        );
      });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  },
);
