import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
export interface AfkSafeZone {
  readonly map: number;
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
}
export interface AntiAfkSettings {
  readonly enabled: boolean;
  readonly checkMinutes: number;
  readonly applyToVips: boolean;
  readonly maxWarnings: number;
  readonly showWarnings: boolean;
  /** 0 = warp to Lorencia, 1 = disconnect (DTData/Common.ini [AntiAfk] Type). */
  readonly action: 0 | 1;
  readonly safeZones: readonly AfkSafeZone[];
}
/** MU_ANTI_AFK_* (DTData/Common.ini [AntiAfk]); disabled by default. */
export function readAntiAfkSettings(
  env: NodeJS.ProcessEnv = {},
  safeZones: readonly AfkSafeZone[] = [],
): AntiAfkSettings {
  const integer = (name: string, fallback: number, min: number, max: number) => {
    const value = env[name] ?? String(fallback);
    if (!/^\d+$/.test(value) || Number(value) < min || Number(value) > max) throw Error(`Invalid ${name}`);
    return Number(value);
  };
  return Object.freeze({
    enabled: integer("MU_ANTI_AFK_ENABLED", 0, 0, 1) === 1,
    checkMinutes: integer("MU_ANTI_AFK_CHECK_MINUTES", 1, 1, 1440),
    applyToVips: integer("MU_ANTI_AFK_APPLY_TO_VIPS", 1, 0, 1) === 1,
    maxWarnings: integer("MU_ANTI_AFK_MAX_WARNINGS", 3, 1, 100),
    showWarnings: integer("MU_ANTI_AFK_SHOW_WARNINGS", 1, 0, 1) === 1,
    action: integer("MU_ANTI_AFK_ACTION", 0, 0, 1) as 0 | 1,
    safeZones,
  });
}
/** config/commands/AfkSafeZones.json, the named-field form of DTData/AfkSafeZones.txt. */
export function parseAfkSafeZones(json: unknown): readonly AfkSafeZone[] {
  const rows = (json as { zones?: unknown })?.zones;
  if (!Array.isArray(rows) || rows.length > 1000) throw Error("Invalid AFK safe zone table");
  return Object.freeze(
    rows.map((r: AfkSafeZone) => {
      const ok = (v: unknown, max: number) => typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= max;
      if (
        !ok(r?.map, 255) ||
        !ok(r.x1, 255) ||
        !ok(r.y1, 255) ||
        !ok(r.x2, 255) ||
        !ok(r.y2, 255) ||
        r.x1 > r.x2 ||
        r.y1 > r.y2
      )
        throw Error("Invalid AFK safe zone row");
      return Object.freeze({ map: r.map, x1: r.x1, y1: r.y1, x2: r.x2, y2: r.y2 });
    }),
  );
}
export async function readAfkSafeZones(directory = "/config/commands") {
  return parseAfkSafeZones(JSON.parse(await readFile(resolve(directory, "AfkSafeZones.json"), "utf8")));
}
export const inAfkSafeZone = (zones: readonly AfkSafeZone[], map: number, x: number, y: number) =>
  zones.some((z) => z.map === map && x >= z.x1 && x <= z.x2 && y >= z.y1 && y <= z.y2);
export type AfkVerdict = { kind: "ok" } | { kind: "warn"; count: number } | { kind: "punish"; count: number };
/** One periodic check. `active` = the client sent gameplay input since the previous check. Returns the new warning count. */
export function afkCheck(
  settings: AntiAfkSettings,
  state: { warnings: number },
  seen: { active: boolean; vip: boolean; map: number; x: number; y: number },
): AfkVerdict {
  if (
    !settings.enabled ||
    seen.active ||
    (seen.vip && !settings.applyToVips) ||
    inAfkSafeZone(settings.safeZones, seen.map, seen.x, seen.y)
  ) {
    state.warnings = 0;
    return { kind: "ok" };
  }
  state.warnings++;
  if (state.warnings >= settings.maxWarnings) {
    const count = state.warnings;
    state.warnings = 0;
    return { kind: "punish", count };
  }
  return { kind: "warn", count: state.warnings };
}
