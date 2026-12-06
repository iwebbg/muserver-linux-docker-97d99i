import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
export interface ZenDropRule {
  readonly minZen: number;
  readonly maxZen: number;
  /** null = any map (the source's -1). */
  readonly dropMap: number | null;
  readonly exceptMap: number | null;
  /** The monster definition number; null = any monster. */
  readonly monster: number | null;
  readonly minLevel: number | null;
  readonly maxLevel: number | null;
  /** Chance out of 1000. */
  readonly rate: number;
}
const bounded = (v: unknown, min: number, max: number): v is number =>
  typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;
const optional = (v: unknown, min: number, max: number) => v === null || bounded(v, min, max);
/** config/monsters/ZenDropSystem.json, the named-field form of DTData/ZenDropSystem.txt. */
export function parseZenDrops(json: unknown): readonly ZenDropRule[] {
  const rows = (json as { rules?: unknown })?.rules;
  if (!Array.isArray(rows) || rows.length > 1000) throw Error("Invalid zen drop table");
  return Object.freeze(
    rows.map((r: ZenDropRule) => {
      if (
        !bounded(r?.minZen, 1, 2000000000) ||
        !bounded(r.maxZen, 1, 2000000000) ||
        r.minZen > r.maxZen ||
        !optional(r.dropMap, 0, 255) ||
        !optional(r.exceptMap, 0, 255) ||
        !optional(r.monster, 0, 65535) ||
        !optional(r.minLevel, 0, 1000) ||
        !optional(r.maxLevel, 0, 1000) ||
        (r.minLevel !== null && r.maxLevel !== null && r.minLevel > r.maxLevel) ||
        !bounded(r.rate, 0, 1000)
      )
        throw Error("Invalid zen drop row");
      return Object.freeze({ ...r });
    }),
  );
}
export async function readZenDrops(directory = process.env.MU_MONSTERS_DIR ?? "config/monsters") {
  return parseZenDrops(JSON.parse(await readFile(resolve(directory, "ZenDropSystem.json"), "utf8")));
}
/** The extra Zen amounts one killed monster drops: every matching row rolls its own rate/1000 chance (assumption:
 * the rows are independent and the amount is uniform between minZen and maxZen). `random` is the 15-bit source rand. */
export function rollZenDrops(
  rules: readonly ZenDropRule[],
  monster: { definition: number; level: number; map: number },
  random: () => number,
) {
  const amounts: number[] = [];
  for (const r of rules) {
    if (
      (r.dropMap !== null && r.dropMap !== monster.map) ||
      (r.exceptMap !== null && r.exceptMap === monster.map) ||
      (r.monster !== null && r.monster !== monster.definition) ||
      (r.minLevel !== null && monster.level < r.minLevel) ||
      (r.maxLevel !== null && monster.level > r.maxLevel) ||
      r.rate === 0
    )
      continue;
    if (random() % 1000 >= r.rate) continue;
    amounts.push(r.minZen + (r.maxZen > r.minZen ? random() % (r.maxZen - r.minZen + 1) : 0));
  }
  return amounts;
}
