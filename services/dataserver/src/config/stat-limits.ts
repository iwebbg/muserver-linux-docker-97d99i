import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
export interface StatLimit {
  readonly Strength: number;
  readonly Dexterity: number;
  readonly Vitality: number;
  readonly Energy: number;
}
const classes = [0, 1, 16, 17, 32, 33, 48];
/** config/commands/CharacterStatLimits.json, the named-field form of DTData/Character.ini: the most points one stat of a class may
 * hold. A class without a row keeps MU_MAX_STAT, and MU_MAX_STAT stays the upper bound of every row. */
export function parseStatLimits(json: unknown): ReadonlyMap<number, StatLimit> {
  const rows = (json as { classes?: unknown })?.classes;
  if (!Array.isArray(rows) || rows.length > classes.length) throw Error("Invalid character stat limit table");
  const map = new Map<number, StatLimit>();
  for (const row of rows as (StatLimit & { class: number })[]) {
    if (
      !classes.includes(row?.class) ||
      map.has(row.class) ||
      (["Strength", "Dexterity", "Vitality", "Energy"] as const).some(
        (f) => !Number.isInteger(row[f]) || row[f] < 1 || row[f] > 32767,
      )
    )
      throw Error("Invalid character stat limit row");
    map.set(row.class, Object.freeze({ ...row }));
  }
  return map;
}
export async function readStatLimits(directory = process.env.MU_COMMANDS_DIR ?? "config/commands") {
  return parseStatLimits(JSON.parse(await readFile(resolve(directory, "CharacterStatLimits.json"), "utf8")));
}
/** The cap of one stat for a class: the class row (if any) bounded by MU_MAX_STAT. */
export function statCap(
  policy: { maxStat: number; classLimits?: ReadonlyMap<number, StatLimit> },
  heroClass: number,
  field: keyof StatLimit,
) {
  return Math.min(policy.maxStat, policy.classLimits?.get(heroClass)?.[field] ?? policy.maxStat);
}
