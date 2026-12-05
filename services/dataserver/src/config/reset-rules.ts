import { constants } from "node:fs";
import { open } from "node:fs/promises";
import { join } from "node:path";

export interface ResetTier {
  readonly minLevel: number;
  readonly price: number;
  readonly priceFormula: number;
  readonly resetStats: number;
  readonly bonusPoints: number;
  readonly bonusPointsFormula: number;
  readonly bonusCredits: number;
  readonly requireEmptyInventory: number;
  readonly clearInventory: number;
  readonly requireItem: number;
}
export interface RequiredResetItem {
  readonly group: number;
  readonly index: number;
  readonly name: string;
  readonly level: number;
  readonly count: number;
}
interface SharedResetRule {
  readonly classCode: number;
  readonly requiredItem: RequiredResetItem;
  readonly clearPlayerKills: number;
}
export interface ResetRule extends SharedResetRule {
  readonly minResets: number;
  readonly maxResets: number;
  readonly normal: ResetTier;
  readonly vip: ResetTier;
}
export interface GrandResetRule extends SharedResetRule {
  readonly minGrandResets: number;
  readonly maxGrandResets: number;
  readonly normal: ResetTier & { readonly requiredResets: number };
  readonly vip: ResetTier & { readonly requiredResets: number };
}
export interface ResetRuleTables {
  readonly reset: readonly ResetRule[];
  readonly grandReset: readonly GrandResetRule[];
}
const MAX_BYTES = 1048576,
  MAX_ROWS = 1000,
  INT_MAX = 2147483647;
function invalid(path: string): never {
  throw Error(`Invalid reset rules: ${path}`);
}
function record(input: unknown, keys: readonly string[], path: string): Record<string, unknown> {
  if (!input || typeof input !== "object" || Array.isArray(input)) return invalid(path);
  const value = input as Record<string, unknown>;
  if (Object.keys(value).length !== keys.length || keys.some((key) => !Object.hasOwn(value, key))) return invalid(path);
  return value;
}
function integer(value: unknown, min: number, max: number, path: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < min || value > max) return invalid(path);
  return value;
}
const tierKeys = [
  "minLevel",
  "price",
  "priceFormula",
  "resetStats",
  "bonusPoints",
  "bonusPointsFormula",
  "bonusCredits",
  "requireEmptyInventory",
  "clearInventory",
  "requireItem",
];
function tier(input: unknown, path: string, grand: boolean) {
  const v = record(input, grand ? [...tierKeys, "requiredResets"] : tierKeys, path);
  const n = (key: string, min: number, max: number) => integer(v[key], min, max, `${path}.${key}`);
  return Object.freeze({
    minLevel: n("minLevel", 1, 400),
    price: n("price", 0, 2000000000),
    priceFormula: n("priceFormula", 0, 1),
    resetStats: n("resetStats", 0, 1),
    bonusPoints: n("bonusPoints", 0, INT_MAX),
    bonusPointsFormula: n("bonusPointsFormula", 0, 7),
    bonusCredits: n("bonusCredits", 0, INT_MAX),
    requireEmptyInventory: n("requireEmptyInventory", 0, 2),
    clearInventory: n("clearInventory", 0, 2),
    requireItem: n("requireItem", 0, 1),
    ...(grand ? { requiredResets: n("requiredResets", 0, INT_MAX) } : {}),
  });
}
function requiredItem(input: unknown, path: string): RequiredResetItem {
  const v = record(input, ["group", "index", "name", "level", "count"], path);
  if (typeof v.name !== "string" || !/^[\x20-\x7e]{1,64}$/.test(v.name)) invalid(`${path}.name`);
  return Object.freeze({
    group: integer(v.group, 0, 15, `${path}.group`),
    index: integer(v.index, 0, 31, `${path}.index`),
    name: v.name as string,
    level: integer(v.level, 0, 15, `${path}.level`),
    count: integer(v.count, 0, INT_MAX, `${path}.count`),
  });
}
/** Structural validation only: formula execution/row selection belongs to the future command path.
 * Retain numeric source flags and all formula IDs, including unverified 5/6 semantics. */
export function parseResetRules(input: unknown): readonly ResetRule[];
export function parseResetRules(input: unknown, grand: false): readonly ResetRule[];
export function parseResetRules(input: unknown, grand: true): readonly GrandResetRule[];
export function parseResetRules(input: unknown, grand = false): readonly (ResetRule | GrandResetRule)[] {
  const label = grand ? "GrandResetSystem.json" : "ResetSystem.json";
  if (!Array.isArray(input) || input.length > MAX_ROWS) invalid(label);
  const minKey = grand ? "minGrandResets" : "minResets",
    maxKey = grand ? "maxGrandResets" : "maxResets";
  return Object.freeze(
    input.map((row: unknown, index: number) => {
      const path = `${label}[${index}]`,
        v = record(row, ["classCode", minKey, maxKey, "normal", "vip", "requiredItem", "clearPlayerKills"], path),
        classCode = integer(v.classCode, -1, 48, `${path}.classCode`),
        min = integer(v[minKey], -1, INT_MAX, `${path}.${minKey}`),
        max = integer(v[maxKey], -1, INT_MAX, `${path}.${maxKey}`);
      if (![-1, 0, 1, 16, 17, 32, 33, 48].includes(classCode)) invalid(`${path}.classCode`);
      if (min !== -1 && max !== -1 && min > max) invalid(`${path}.${maxKey}`);
      const normal = tier(v.normal, `${path}.normal`, grand),
        vip = tier(v.vip, `${path}.vip`, grand),
        item = requiredItem(v.requiredItem, `${path}.requiredItem`),
        clearPlayerKills = integer(v.clearPlayerKills, 0, 1, `${path}.clearPlayerKills`);
      if ((normal.requireItem || vip.requireItem) && item.count === 0) invalid(`${path}.requiredItem.count`);
      const shared = { classCode, normal, vip, requiredItem: item, clearPlayerKills };
      if (grand)
        return Object.freeze({
          ...shared,
          minGrandResets: min,
          maxGrandResets: max,
          normal: normal as GrandResetRule["normal"],
          vip: vip as GrandResetRule["vip"],
        });
      return Object.freeze({ ...shared, minResets: min, maxResets: max });
    }),
  );
}
async function readJson(path: string): Promise<unknown> {
  // Nonblocking open rejects FIFOs/devices via fstat rather than hanging startup.
  const file = await open(path, constants.O_RDONLY | constants.O_NONBLOCK);
  try {
    const info = await file.stat();
    if (!info.isFile() || info.size > MAX_BYTES) invalid(path);
    const buffer = Buffer.alloc(MAX_BYTES + 1);
    let size = 0;
    while (size < buffer.length) {
      const { bytesRead } = await file.read(buffer, size, buffer.length - size, null);
      if (!bytesRead) break;
      size += bytesRead;
    }
    if (size > MAX_BYTES) invalid(path);
    try {
      return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(buffer.subarray(0, size)));
    } catch {
      // Do not echo file contents in startup errors.
      return invalid(path);
    }
  } finally {
    await file.close();
  }
}
/** No fallback to source .dat files or implicit defaults when an operator file is invalid. */
export async function readResetRuleTables(directory = "/config/commands"): Promise<ResetRuleTables> {
  const reset = parseResetRules(await readJson(join(directory, "ResetSystem.json"))),
    grandReset = parseResetRules(await readJson(join(directory, "GrandResetSystem.json")), true);
  return Object.freeze({ reset, grandReset });
}
