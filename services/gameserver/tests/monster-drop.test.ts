import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { readItemDefinitions } from "../src/items/definitions.ts";
import {
  buildCommonDropList,
  buildExcellentDropList,
  ordinaryDropLevel,
  rareDropLevel,
  dropBaseDurability,
  type DropTemplate,
} from "../src/monster-drop-lists.ts";
import { resolveMonsterDrop, excellentDropOptions, readExcellentOptionRange } from "../src/monster-drop.ts";
import { buildMonsterDropReference } from "./monster-drop-reference.ts";
const items = await readItemDefinitions("config/items"),
  settings = { devilSquareEnabled: true, eyesRate: 3, keyRate: 3 };
function rng(seed: number) {
  let state = seed >>> 0,
    calls = 0;
  return {
    next() {
      calls++;
      state = (Math.imul(state, 214013) + 2531011) >>> 0;
      return (state >>> 16) & 32767;
    },
    get calls() {
      return calls;
    },
  };
}
const common = [
    { definition: 1, level: 2, durability: 20 },
    { definition: 449, level: 0, durability: 3 },
    { definition: 461, level: 0, durability: 0 },
  ],
  warehouse = [
    { definition: 1, level: 0, durability: 0 },
    { definition: 248, level: 0, durability: 0 },
    { definition: 399, level: 0, durability: 0 },
  ];
test("drop eligibility preserves source strict rare threshold, MondownFlag, ring/orb RNG and complete durability formula", () => {
  const apple = items.get(448)!;
  assert.equal(ordinaryDropLevel(apple, apple.level), 0);
  assert.equal(ordinaryDropLevel({ ...apple, drop: false }, apple.level), -1);
  assert.equal(rareDropLevel({ ...apple, drop: false }, apple.level + 1), true);
  assert.equal(rareDropLevel(apple, apple.level), false);
  assert.equal(
    ordinaryDropLevel(items.get(426), 100, () => 0),
    5,
  );
  assert.equal(
    ordinaryDropLevel(items.get(395), 100, () => 0),
    6,
  );
  assert.equal(
    ordinaryDropLevel(items.get(395), 100, () => 1),
    -1,
  );
  assert.equal(dropBaseDurability(items.get(432)!, 11, 63), 128);
  assert.equal(dropBaseDurability(items.get(1)!, 11, 1), items.get(1)!.durability + 36);
  let calls = 0;
  assert.equal(
    ordinaryDropLevel(undefined, 100, () => {
      calls++;
      return 0;
    }),
    -1,
  );
  assert.equal(calls, 0);
  assert.deepEqual(
    buildCommonDropList(items, 150, 4, settings, () => {
      throw Error("unexpected RNG");
    }),
    [],
  );
  assert.deepEqual(
    buildExcellentDropList(items, 25, 4, () => {
      throw Error("unexpected RNG");
    }),
    [],
  );
  assert.throws(() => buildCommonDropList(items, 1, 1, { ...settings, eyesRate: 0 }));
  assert.throws(() => excellentDropOptions(() => 32768));
});
test("source excellent early return, float32 Zen and independent four-pile burst retain draw order", () => {
  const input = {
    level: 30,
    map: 0,
    x: 1,
    y: 1,
    money: 999,
    itemRate: 100,
    moneyRate: 100,
    dropPercent: 70,
    moneyBonus: 30,
    common,
    excellent: [] as DropTemplate[],
  };
  let calls = 0;
  assert.deepEqual(
    resolveMonsterDrop(input, items, () => {
      calls++;
      return 1;
    }),
    { item: null, zen: [] },
  );
  assert.equal(calls, 1);
  const raw = [0, 99, 0, 1, 0, 2, 1, 1, 2, 0, 0, 0];
  let at = 0;
  const result = resolveMonsterDrop(input, items, () => raw[at++]!);
  assert.equal(result.item, null);
  assert.equal(result.zen.length, 5);
  assert.equal(result.zen[0]!.money, 1305);
  assert.deepEqual(result.zen[1], { x: -1, y: 1, money: 999 });
  assert.equal(at, 12);
  assert.throws(
    () => resolveMonsterDrop({ ...input, common: [], money: 2147483647, moneyBonus: 0 }, items, () => 0),
    /Unrepresentable/,
  );
  assert.throws(() => resolveMonsterDrop({ ...input, map: 9 }, items));
});
test(
  "common/excellent lists and complete ordinary death-drop body match source records and RNG counts",
  { timeout: 120000 },
  async () => {
    const directory = await mkdtemp(join(tmpdir(), "mu-monster-drop-"));
    try {
      const binary = await buildMonsterDropReference(directory),
        cases: { input: string; expected: number[] }[] = [],
        templates = (rows: readonly DropTemplate[]) => rows.flatMap((r) => [r.definition, r.level, r.durability]);
      const push = (
        mode: number,
        level: number,
        max: number,
        seed: number,
        enabled: boolean,
        filled: number,
        money: number,
        itemRate: number,
        moneyRate: number,
        percent: number,
        bonus: number,
        x: number,
        y: number,
        rows: readonly DropTemplate[] = [],
        ware: readonly DropTemplate[] = [],
      ) => {
        const random = rng(seed),
          header = [
            mode,
            level,
            max,
            Number(enabled),
            3,
            3,
            seed,
            filled,
            money,
            itemRate,
            moneyRate,
            percent,
            bonus,
            x,
            y,
            rows.length,
            ware.length,
          ],
          input = [...header, ...templates(rows), ...templates(ware)].join(" ");
        let expected: number[];
        if (mode === 1) {
          const before = Array.from({ length: filled }, () => ({ definition: 1, level: 0, durability: 18 })),
            list = buildCommonDropList(
              items,
              level,
              max,
              { ...settings, devilSquareEnabled: enabled },
              () => random.next(),
              before,
            );
          expected = [random.calls, list.length, ...templates(list)];
        } else if (mode === 2) {
          const list = buildExcellentDropList(items, level, max, () => random.next());
          expected = [random.calls, list.length, ...templates(list)];
        } else {
          const roll = resolveMonsterDrop(
            {
              level,
              map: 0,
              x,
              y,
              money,
              itemRate,
              moneyRate,
              dropPercent: percent,
              moneyBonus: bonus,
              common: rows,
              excellent: ware,
            },
            items,
            () => random.next(),
          );
          expected = [
            random.calls,
            roll.item ? 1 : 0,
            ...(roll.item
              ? [
                  roll.item.definition,
                  roll.item.level,
                  roll.item.durability,
                  roll.item.skill,
                  roll.item.luck,
                  roll.item.option,
                  roll.item.excellent,
                  Number(roll.item.serial),
                ]
              : []),
            roll.zen.length,
            ...roll.zen.flatMap((z) => [z.x, z.y, z.money]),
          ];
        }
        cases.push({ input, expected });
      };
      for (const level of [0, 1, 6, 16, 40, 41, 54, 55, 66, 67, 100, 149, 150])
        for (const enabled of [false, true]) push(1, level, 4, 97 + level, enabled, 0, 0, 1, 1, 70, 0, 100, 100);
      push(1, 40, 4, 217, true, 999, 0, 1, 1, 70, 0, 100, 100);
      push(1, 40, 0, 777, false, 1000, 0, 1, 1, 70, 0, 100, 100);
      for (const level of [25, 26, 40, 41, 54, 55, 66, 67, 100, 149, 175])
        for (const max of [0, 4]) push(2, level, max, 187 + level, true, 0, 0, 1, 1, 70, 0, 100, 100);
      for (const level of [150, 32767])
        push(3, level, 4, 773, true, 0, 1234, 100, 20, 70, 0, 100, 100, common, warehouse);
      for (let i = 0; i < 1600; i++)
        push(
          3,
          30 + (i % 100),
          4,
          i + 1,
          true,
          0,
          i % 9 === 0 ? 0 : 10000 + i,
          i % 5 === 0 ? 0 : 150,
          i % 7 === 0 ? 0 : 20,
          i % 11 === 0 ? 0 : 70,
          i % 13 === 0 ? 30 : 0,
          i % 256,
          (i * 7) % 256,
          i % 17 === 0 ? [] : common,
          i % 19 === 0 ? [] : warehouse,
        );
      // Deliberate excellent branch seeds: empty warehouse and second-class rerolls.
      let found = 0;
      for (let seed = 1; found < 80; seed++) {
        const random = rng(seed);
        if (random.next() % 120 === 1) {
          push(3, 100, 4, seed, true, 0, 12345, 1, 1, 70, 0, 100, 100, common, found % 2 === 0 ? [] : warehouse);
          found++;
        }
      }
      const catalog = [
          items.size,
          ...[...items.values()].map((d) =>
            [
              d.id,
              d.level,
              Number(d.drop),
              d.durability + (d.group <= 5 ? d.magicDurability : 0),
              Number(d.serial),
              ...Array.from({ length: 4 }, (_, i) => d.classes[i] ?? 0),
            ].join(" "),
          ),
        ].join("\n"),
        input = catalog + "\n" + cases.length + "\n" + cases.map((c) => c.input).join("\n") + "\n",
        run = spawnSync(binary, [], { input, encoding: "utf8", timeout: 60000, maxBuffer: 16 * 1024 * 1024 });
      assert.equal(
        run.status,
        0,
        JSON.stringify({
          signal: run.signal,
          error: run.error?.message,
          stderr: run.stderr,
          tail: run.stdout?.slice(-500),
        }),
      );
      const lines = run.stdout.trim().split("\n");
      assert.equal(lines.length, cases.length);
      cases.forEach((c, i) =>
        assert.deepEqual(lines[i]!.split(" ").map(Number), c.expected, `source case${i} ${c.input.slice(0, 90)}`),
      );
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  },
);
test("rejected constant RNG is bounded by the supplied source's outer attempt guard", { timeout: 30000 }, () => {
  let calls = 0;
  const rows = buildCommonDropList(items, 1, 4, settings, () => {
    calls++;
    return 0;
  });
  assert.deepEqual(rows, []);
  assert.equal(calls, 9000000);
});
test("MU_EXCELLENT_DROP_*_OPTIONS bounds the number of distinct excellent option bits; unset keeps the source roll", () => {
  const bits = (n: number) => n.toString(2).replace(/0/g, "").length;
  assert.equal(readExcellentOptionRange({}), undefined);
  const range = readExcellentOptionRange({ MU_EXCELLENT_DROP_MIN_OPTIONS: "2", MU_EXCELLENT_DROP_MAX_OPTIONS: "3" })!;
  assert.deepEqual(range, { min: 2, max: 3 });
  let seed = 1;
  const random = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff), (seed >> 8) & 0x7fff);
  const seen = new Set<number>();
  for (let i = 0; i < 300; i++) {
    const value = excellentDropOptions(random, range);
    assert.ok(value > 0 && value < 64);
    seen.add(bits(value));
  }
  assert.deepEqual([...seen].sort(), [2, 3]);
  assert.equal(bits(excellentDropOptions(random, { min: 6, max: 6 })), 6);
  for (const bad of [
    { MU_EXCELLENT_DROP_MIN_OPTIONS: "0", MU_EXCELLENT_DROP_MAX_OPTIONS: "2" },
    { MU_EXCELLENT_DROP_MIN_OPTIONS: "3", MU_EXCELLENT_DROP_MAX_OPTIONS: "2" },
    { MU_EXCELLENT_DROP_MIN_OPTIONS: "1", MU_EXCELLENT_DROP_MAX_OPTIONS: "7" },
    { MU_EXCELLENT_DROP_MIN_OPTIONS: "x" },
  ])
    assert.throws(() => readExcellentOptionRange(bad), /Invalid/);
});
