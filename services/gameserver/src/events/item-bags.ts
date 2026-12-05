import { resolve } from "node:path";
import { readdir } from "node:fs/promises";
import { readJsonResource } from "../config/json-resource.ts";
export interface EventBagItem {
  readonly group: number;
  readonly index: number;
  readonly level: number;
  readonly skill: number;
  readonly excellent: number;
  readonly option: number;
}
const fields = { group: 15, index: 31, level: 15, skill: 1, excellent: 1, option: 7 } as const;
/** Source CItemBag::LoadItem uses column5/op2 to split normal/excellent pools.
 * Do not interpret that source column as an unconditional luck bonus. */
export function parseEventBagDocument(
  input: unknown,
  definitions: ReadonlyMap<number, unknown>,
  path = "eventitembag.json",
): readonly EventBagItem[] {
  const fail = (location: string): never => {
    throw Error(`Invalid ${path}: ${location}`);
  };
  const object = (value: unknown, keys: readonly string[], location: string) => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return fail(location);
    const row = value as Record<string, unknown>;
    if (
      Object.keys(row).some((key) => key !== "_comment" && !keys.includes(key)) ||
      keys.some((key) => !Object.hasOwn(row, key))
    )
      fail(location + " fields");
    if (
      Object.hasOwn(row, "_comment") &&
      (typeof row._comment !== "string" ||
        Buffer.byteLength(row._comment, "utf8") > 2048 ||
        /[\x00-\x1f\x7f]/.test(row._comment))
    )
      fail(location + "._comment");
    return row;
  };
  const document = object(input, ["items"], "document");
  if (!Array.isArray(document.items) || document.items.length > 100) fail("items: maximum100 rows");
  return Object.freeze(
    (document.items as unknown[]).map((value, i) => {
      const row = object(value, Object.keys(fields), `items[${i}]`);
      for (const [key, max] of Object.entries(fields))
        if (typeof row[key] !== "number" || !Number.isInteger(row[key]) || row[key] < 0 || row[key] > max)
          fail(`items[${i}].${key}: expected integer0..${max}`);
      const item = Object.fromEntries(Object.keys(fields).map((key) => [key, row[key]])) as unknown as EventBagItem;
      if (!definitions.has(item.group * 32 + item.index)) fail(`items[${i}]: unknown item ${item.group}/${item.index}`);
      return Object.freeze(item);
    }),
  );
}
export const eventBagNames = Object.freeze([
  "eventitembag",
  ...Array.from({ length: 11 }, (_, i) => `eventitembag${i + 2}`),
]);
export async function readEventBags(directory: string, definitions: ReadonlyMap<number, unknown>) {
  const names = await readdir(directory);
  for (const name of names)
    if (name.endsWith(".json") && !eventBagNames.some((bag) => name === bag + ".json"))
      throw Error(`Unexpected event bag file: ${name}`);
  const result = new Map<string, readonly EventBagItem[]>();
  for (const name of eventBagNames) {
    const path = resolve(directory, name + ".json");
    result.set(name, parseEventBagDocument(await readJsonResource(path), definitions, path));
  }
  return result;
}
