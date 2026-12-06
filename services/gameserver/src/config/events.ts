import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
/** One row of DTData/EventManager.dat. null = the source's -1 (every day / week day / month / year). */
export interface EventRow {
  /** 0 Happy Hour, 1 Party Bonus (2 Sky Event, 3 Lucky Jewels, 4 Lucky Mixes are not implemented and are ignored). */
  readonly event: number;
  readonly dayOfMonth: number | null;
  /** 1 = Monday .. 7 = Sunday (assumption: the ini only says 1-7). */
  readonly dayOfWeek: number | null;
  readonly month: number | null;
  readonly year: number | null;
  readonly hour: number;
  readonly minute: number;
}
export interface EventSettings {
  readonly managerEnabled: boolean;
  readonly happyHour: {
    readonly enabled: boolean;
    readonly durationMinutes: number;
    readonly bonusExp: number;
    readonly bonusDrop: number;
  };
  readonly partyBonus: { readonly enabled: boolean; readonly durationMinutes: number; readonly bonusPercent: number };
  readonly schedule: readonly EventRow[];
}
const bounded = (v: unknown, min: number, max: number): v is number =>
  typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;
const optional = (v: unknown, min: number, max: number) => v === null || bounded(v, min, max);
export function parseEventSchedule(json: unknown): readonly EventRow[] {
  const rows = (json as { events?: unknown })?.events;
  if (!Array.isArray(rows) || rows.length > 1000) throw Error("Invalid event schedule");
  return Object.freeze(
    rows.map((r: EventRow) => {
      if (
        !bounded(r?.event, 0, 4) ||
        !optional(r.dayOfMonth, 1, 31) ||
        !optional(r.dayOfWeek, 1, 7) ||
        !optional(r.month, 1, 12) ||
        !optional(r.year, 2000, 3000) ||
        !bounded(r.hour, 0, 24) ||
        !bounded(r.minute, 0, 60)
      )
        throw Error("Invalid event schedule row");
      return Object.freeze({ ...r });
    }),
  );
}
export async function readEventSchedule(directory = "/config/events") {
  return parseEventSchedule(JSON.parse(await readFile(resolve(directory, "EventManager.json"), "utf8")));
}
/** MU_EVENT_MANAGER_ENABLED (Events.ini [EventManager]; off by default, DarksTeam ships 1), MU_HAPPY_HOUR_* and MU_PARTY_BONUS_*. */
export function readEventSettings(env: NodeJS.ProcessEnv = {}, schedule: readonly EventRow[] = []): EventSettings {
  const integer = (name: string, fallback: number, min: number, max: number) => {
    const value = env[name] ?? String(fallback);
    if (!/^\d+$/.test(value) || Number(value) < min || Number(value) > max) throw Error(`Invalid ${name}`);
    return Number(value);
  };
  return Object.freeze({
    managerEnabled: integer("MU_EVENT_MANAGER_ENABLED", 0, 0, 1) === 1,
    happyHour: Object.freeze({
      enabled: integer("MU_HAPPY_HOUR_ENABLED", 1, 0, 1) === 1,
      durationMinutes: integer("MU_HAPPY_HOUR_DURATION", 60, 1, 1440),
      bonusExp: integer("MU_HAPPY_HOUR_BONUS_EXP", 400, 0, 100000),
      bonusDrop: integer("MU_HAPPY_HOUR_BONUS_DROP", 10, 0, 100),
    }),
    partyBonus: Object.freeze({
      enabled: integer("MU_PARTY_BONUS_ENABLED", 1, 0, 1) === 1,
      durationMinutes: integer("MU_PARTY_BONUS_DURATION", 30, 1, 1440),
      bonusPercent: integer("MU_PARTY_BONUS_EXP_PERCENT", 10, 0, 100000),
    }),
    schedule,
  });
}
