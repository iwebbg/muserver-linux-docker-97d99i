import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
export interface MapBonus {
  readonly map: number;
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
  readonly bonusExp: number;
}
export interface DynamicRate {
  readonly minLevel: number | null;
  readonly maxLevel: number | null;
  readonly minResets: number | null;
  readonly maxResets: number | null;
  readonly experience: number;
}
export interface RatePosition {
  readonly level: number;
  readonly resets: number;
  readonly map: number;
  readonly x: number;
  readonly y: number;
}
/** config/experience/ExpSystem.json (map rectangle bonus) and DynamicExpSystem.json (level/reset rate). */
export class ExperienceRules {
  readonly mapBonuses: readonly MapBonus[];
  readonly dynamicEnabled: boolean;
  readonly dynamicRates: readonly DynamicRate[];
  constructor(mapBonuses: readonly MapBonus[] = [], dynamicEnabled = false, dynamicRates: readonly DynamicRate[] = []) {
    this.mapBonuses = mapBonuses;
    this.dynamicEnabled = dynamicEnabled;
    this.dynamicRates = dynamicRates;
  }
  /** The experience rate that replaces `base` for this player: the first matching dynamic row, if enabled. */
  baseRate(base: number, p: RatePosition) {
    if (!this.dynamicEnabled) return base;
    const within = (v: number, min: number | null, max: number | null) =>
      (min === null || v >= min) && (max === null || v <= max);
    const row = this.dynamicRates.find(
      (r) => within(p.level, r.minLevel, r.maxLevel) && within(p.resets, r.minResets, r.maxResets),
    );
    return row ? row.experience : base;
  }
  /** The first map rectangle bonus that holds the player, else 0. */
  mapBonus(p: RatePosition) {
    return (
      this.mapBonuses.find((r) => r.map === p.map && p.x >= r.x1 && p.x <= r.x2 && p.y >= r.y1 && p.y <= r.y2)
        ?.bonusExp ?? 0
    );
  }
}
const int = (v: unknown, min: number, max: number): v is number =>
  typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;
const optional = (v: unknown, min: number, max: number) => v === null || int(v, min, max);
export function parseExperienceRules(expSystem: unknown, dynamic: unknown) {
  const exp = expSystem as { rules?: unknown },
    dyn = dynamic as { enabled?: unknown; rules?: unknown };
  if (!Array.isArray(exp?.rules) || exp.rules.length > 1000) throw Error("Invalid experience system table");
  if ((dyn?.enabled !== 0 && dyn?.enabled !== 1) || !Array.isArray(dyn.rules) || dyn.rules.length > 1000)
    throw Error("Invalid dynamic experience table");
  const mapBonuses = exp.rules.map((row: MapBonus) => {
    if (
      !int(row?.map, 0, 255) ||
      !int(row.x1, 0, 255) ||
      !int(row.y1, 0, 255) ||
      !int(row.x2, 0, 255) ||
      !int(row.y2, 0, 255) ||
      row.x1 > row.x2 ||
      row.y1 > row.y2 ||
      !int(row.bonusExp, 0, 100000)
    )
      throw Error("Invalid experience system row");
    return Object.freeze({ ...row });
  });
  const dynamicRates = dyn.rules.map((row: DynamicRate) => {
    if (
      !optional(row?.minLevel, 1, 400) ||
      !optional(row.maxLevel, 1, 400) ||
      !optional(row.minResets, 0, 2147483647) ||
      !optional(row.maxResets, 0, 2147483647) ||
      !int(row.experience, 0, 100000) ||
      (row.minLevel !== null && row.maxLevel !== null && row.minLevel > row.maxLevel) ||
      (row.minResets !== null && row.maxResets !== null && row.minResets > row.maxResets)
    )
      throw Error("Invalid dynamic experience row");
    return Object.freeze({ ...row });
  });
  return new ExperienceRules(mapBonuses, dyn.enabled === 1, dynamicRates);
}
export async function readExperienceRules(directory = process.env.MU_EXPERIENCE_DIR ?? "config/experience") {
  const read = async (name: string) => JSON.parse(await readFile(resolve(directory, name), "utf8"));
  return parseExperienceRules(await read("ExpSystem.json"), await read("DynamicExpSystem.json"));
}
