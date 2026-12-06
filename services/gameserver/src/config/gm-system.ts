import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
export interface GameMaster {
  readonly name: string;
  /** Last valid day (inclusive), as the source's day/month/year columns. */
  readonly expireDay: number;
  readonly expireMonth: number;
  readonly expireYear: number;
  readonly moveall: 0 | 1;
  readonly gg: 0 | 1;
  readonly drop: 0 | 1;
  readonly banpost: 0 | 1;
  readonly unbanpost: 0 | 1;
  readonly banchar: 0 | 1;
  readonly unbanchar: 0 | 1;
  readonly reload: 0 | 1;
  readonly setlevel: 0 | 1;
  readonly setzen: 0 | 1;
}
export type GameMasterPermission = Exclude<keyof GameMaster, "name" | "expireDay" | "expireMonth" | "expireYear">;
const permissions = [
  "moveall",
  "gg",
  "drop",
  "banpost",
  "unbanpost",
  "banchar",
  "unbanchar",
  "reload",
  "setlevel",
  "setzen",
] as const;
/** config/commands/GMSystem.json, the named-field form of DTData/GMSystem.ini. `enabled` is [GMSystem] Enable.
 * Names are character names (compared case-insensitively); a row is valid up to and including its expiry date. */
export class GameMasters {
  readonly enabled: boolean;
  private readonly rows: ReadonlyMap<string, GameMaster>;
  constructor(enabled: boolean, rows: ReadonlyMap<string, GameMaster>) {
    this.enabled = enabled;
    this.rows = rows;
  }
  /** The active row for a character name, or undefined (disabled system, unknown name or expired row). */
  find(name: string, now = new Date()) {
    const row = this.enabled ? this.rows.get(name.toLowerCase()) : undefined;
    if (!row) return undefined;
    const today = now.getUTCFullYear() * 10000 + (now.getUTCMonth() + 1) * 100 + now.getUTCDate();
    return today <= row.expireYear * 10000 + row.expireMonth * 100 + row.expireDay ? row : undefined;
  }
  /** True when the name has a row that has run out (the entry shows MSG311). */
  expired(name: string, now = new Date()) {
    return this.enabled && this.rows.has(name.toLowerCase()) && !this.find(name, now);
  }
  isGameMaster(name: string, now = new Date()) {
    return this.find(name, now) !== undefined;
  }
  can(name: string, permission: GameMasterPermission, now = new Date()) {
    return this.find(name, now)?.[permission] === 1;
  }
}
export function parseGmSystem(json: unknown) {
  const document = json as { enabled?: unknown; gameMasters?: unknown };
  if ((document?.enabled !== 0 && document?.enabled !== 1) || !Array.isArray(document.gameMasters))
    throw Error("Invalid GM system table");
  if (document.gameMasters.length > 200) throw Error("Invalid GM system table");
  const rows = new Map<string, GameMaster>();
  for (const row of document.gameMasters) {
    const r = row as GameMaster;
    if (
      typeof r?.name !== "string" ||
      !/^[A-Za-z0-9_]{1,10}$/.test(r.name) ||
      rows.has(r.name.toLowerCase()) ||
      !Number.isInteger(r.expireDay) ||
      r.expireDay < 1 ||
      r.expireDay > 31 ||
      !Number.isInteger(r.expireMonth) ||
      r.expireMonth < 1 ||
      r.expireMonth > 12 ||
      !Number.isInteger(r.expireYear) ||
      r.expireYear < 2000 ||
      r.expireYear > 9999 ||
      permissions.some((key) => r[key] !== 0 && r[key] !== 1)
    )
      throw Error("Invalid Game Master row");
    rows.set(r.name.toLowerCase(), Object.freeze({ ...r }));
  }
  return new GameMasters(document.enabled === 1, rows);
}
export async function readGmSystem(directory = process.env.MU_COMMANDS_DIR ?? "config/commands") {
  return parseGmSystem(JSON.parse(await readFile(resolve(directory, "GMSystem.json"), "utf8")));
}
