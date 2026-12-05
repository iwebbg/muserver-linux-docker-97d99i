import type { ItemCatalog, ShopItem } from "./catalog.ts";
import { readJsonResource } from "./json-resource.ts";
import { resolve } from "node:path";
const fields = {
  group: 15,
  index: 31,
  level: 15,
  durability: 255,
  skill: 1,
  luck: 1,
  option: 7,
  excellent: 63,
} as const;
export function parseShopDocument(
  input: unknown,
  definitions: ItemCatalog["definitions"],
  path = "shop.json",
): readonly ShopItem[] {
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
  if (!Array.isArray(document.items) || document.items.length > 120) fail("items: maximum120 rows");
  return Object.freeze(
    (document.items as unknown[]).map((value, i) => {
      const row = object(value, Object.keys(fields), `items[${i}]`);
      for (const [key, max] of Object.entries(fields))
        if (typeof row[key] !== "number" || !Number.isInteger(row[key]) || row[key] < 0 || row[key] > max)
          fail(`items[${i}].${key}: expected integer0..${max}`);
      const values = row as unknown as Record<keyof typeof fields, number>,
        definition = values.group * 32 + values.index;
      if (!definitions.has(definition)) fail(`items[${i}]: unknown item ${values.group}/${values.index}`);
      return Object.freeze({
        definition,
        level: values.level,
        durability: values.durability,
        skill: values.skill,
        luck: values.luck,
        option: values.option,
        excellent: values.excellent,
      });
    }),
  );
}
export async function readShopDocument(directory: string, id: number, definitions: ItemCatalog["definitions"]) {
  const path = resolve(directory, `shop${id}.json`);
  return parseShopDocument(await readJsonResource(path), definitions, path);
}
