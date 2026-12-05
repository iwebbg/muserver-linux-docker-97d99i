import { constants } from "node:fs";
import { open } from "node:fs/promises";
import { resolve } from "node:path";
import type { ItemDefinition } from "./catalog.ts";
const numeric = [
  "id",
  "group",
  "index",
  "width",
  "height",
  "level",
  "damageMin",
  "damageMax",
  "speed",
  "durability",
  "magicDurability",
  "defense",
  "magicDefense",
  "blocking",
  "walkSpeed",
  "strength",
  "agility",
  "energy",
  "requiredLevel",
  "price",
  "value",
] as const;
const boolean = ["serial", "option", "drop", "twoHanded"] as const;
const keys = [...numeric, ...boolean, "name", "classes", "resistances"];
function invalid(): never {
  throw Error("Invalid Item.json definitions");
}
/** Named UTF-8 rows replace the legacy item script at runtime. Derived fields
 * stay explicit and are checked so id/group/index/footprints cannot disagree. */
export function parseItemDefinitions(input: unknown): ReadonlyMap<number, Readonly<ItemDefinition>> {
  if (!input || typeof input !== "object" || Array.isArray(input)) invalid();
  const document = input as Record<string, unknown>;
  if (Object.keys(document).some((key) => !["_comment", "items"].includes(key))) invalid();
  const comment = (row: Record<string, unknown>) => {
    if (
      Object.hasOwn(row, "_comment") &&
      (typeof row._comment !== "string" ||
        Buffer.byteLength(row._comment, "utf8") > 2048 ||
        /[\x00-\x1f\x7f]/.test(row._comment))
    )
      invalid();
  };
  comment(document);
  const items = document.items;
  if (!Array.isArray(items) || items.length < 1 || items.length > 512) invalid();
  const result = new Map<number, Readonly<ItemDefinition>>();
  for (const value of items) {
    if (!value || typeof value !== "object" || Array.isArray(value)) invalid();
    const { _comment, ...row } = value as Record<string, unknown>;
    comment(value as Record<string, unknown>);
    if (Object.keys(row).length !== keys.length || keys.some((key) => !Object.hasOwn(row, key))) invalid();
    for (const key of numeric)
      if (typeof row[key] !== "number" || !Number.isSafeInteger(row[key]) || row[key] < 0 || row[key] > 2147483647)
        invalid();
    for (const key of boolean) if (typeof row[key] !== "boolean") invalid();
    const item = row as unknown as ItemDefinition;
    if (
      item.group > 15 ||
      item.index > 31 ||
      item.id !== item.group * 32 + item.index ||
      result.has(item.id) ||
      item.width < 1 ||
      item.width > 8 ||
      item.height < 1 ||
      item.height > 8 ||
      item.damageMin > item.damageMax ||
      item.twoHanded !== (item.group <= 5 && item.width >= 2)
    )
      invalid();
    if (
      typeof item.name !== "string" ||
      item.name.length < 1 ||
      Buffer.byteLength(item.name, "utf8") > 252 ||
      /[\x00-\x1f\x7f]/.test(item.name)
    )
      invalid();
    if (
      !Array.isArray(item.classes) ||
      item.classes.length !== (item.group === 14 ? 0 : 4) ||
      item.classes.some((v) => !Number.isInteger(v) || v < 0 || v > 2)
    )
      invalid();
    if (
      !Array.isArray(item.resistances) ||
      item.resistances.length !== (item.group === 13 ? 4 : 0) ||
      item.resistances.some((v) => !Number.isSafeInteger(v) || v < 0 || v > 2147483647)
    )
      invalid();
    result.set(
      item.id,
      Object.freeze({
        ...item,
        classes: Object.freeze([...item.classes]),
        resistances: Object.freeze([...item.resistances]),
      }),
    );
  }
  return result;
}
export async function readItemDefinitions(directory: string) {
  const file = await open(resolve(directory, "Item.json"), constants.O_RDONLY | constants.O_NONBLOCK);
  try {
    const info = await file.stat();
    if (!info.isFile() || info.size > 1048576) invalid();
    const bytes = Buffer.alloc(1048577);
    let size = 0;
    while (size < bytes.length) {
      const read = await file.read(bytes, size, bytes.length - size, null);
      if (!read.bytesRead) break;
      size += read.bytesRead;
    }
    if (size > 1048576) invalid();
    let input: unknown;
    try {
      input = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(0, size)));
    } catch {
      invalid();
    }
    return parseItemDefinitions(input);
  } finally {
    await file.close();
  }
}
