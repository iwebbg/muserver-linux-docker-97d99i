import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import type { ItemDefinition } from "../items/definitions.ts";
import { dropBaseDurability } from "../monster-drop-lists.ts";
import { excellentDropOptions, type ExcellentOptionRange, type RolledItem } from "../monster-drop.ts";
/** One row of DTData/ItemDropRate.txt as named fields (config/monsters/ItemDropRate.json). null = the source's -1. */
export interface ItemDropRule {
  readonly group: number;
  readonly index: number;
  readonly minLevel: number;
  readonly maxLevel: number;
  readonly skill: 0 | 1;
  readonly luck: 0 | 1;
  readonly add: 0 | 1;
  /** 0 normal, 1 random excellent options, 63 every excellent option. */
  readonly excellent: 0 | 1 | 63;
  readonly minMonsterLevel: number | null;
  readonly maxMonsterLevel: number | null;
  readonly dropMap: number | null;
  readonly exceptMap: number | null;
  readonly monster: number | null;
  /** Chance out of 1000. */
  readonly rate: number;
}
const bounded = (v: unknown, min: number, max: number): v is number =>
  typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;
const optional = (v: unknown, min: number, max: number) => v === null || bounded(v, min, max);
export function parseItemDrops(json: unknown): readonly ItemDropRule[] {
  const rows = (json as { rules?: unknown })?.rules;
  if (!Array.isArray(rows) || rows.length > 2000) throw Error("Invalid item drop table");
  return Object.freeze(
    rows.map((r: ItemDropRule) => {
      if (
        !bounded(r?.group, 0, 15) ||
        !bounded(r.index, 0, 31) ||
        !bounded(r.minLevel, 0, 15) ||
        !bounded(r.maxLevel, 0, 15) ||
        r.minLevel > r.maxLevel ||
        !bounded(r.skill, 0, 1) ||
        !bounded(r.luck, 0, 1) ||
        !bounded(r.add, 0, 1) ||
        ![0, 1, 63].includes(r.excellent) ||
        !optional(r.minMonsterLevel, 0, 1000) ||
        !optional(r.maxMonsterLevel, 0, 1000) ||
        (r.minMonsterLevel !== null && r.maxMonsterLevel !== null && r.minMonsterLevel > r.maxMonsterLevel) ||
        !optional(r.dropMap, 0, 255) ||
        !optional(r.exceptMap, 0, 255) ||
        !optional(r.monster, 0, 65535) ||
        !bounded(r.rate, 0, 1000)
      )
        throw Error("Invalid item drop row");
      return Object.freeze({ ...r });
    }),
  );
}
/** Fails closed at start-up: every row must name an item the item tables define. */
export function validateItemDrops(
  rules: readonly ItemDropRule[],
  items: ReadonlyMap<number, Readonly<ItemDefinition>>,
) {
  for (const r of rules) if (!items.has(r.group * 32 + r.index)) throw Error("Item drop row names an unknown item");
  return rules;
}
export async function readItemDrops(directory = process.env.MU_MONSTERS_DIR ?? "config/monsters") {
  return parseItemDrops(JSON.parse(await readFile(resolve(directory, "ItemDropRate.json"), "utf8")));
}
/** Extra item piles of one killed monster. Every matching row rolls its own rate/1000 chance (assumption: rows are
 * independent of each other and of the ordinary drop); the level is uniform in [minLevel, maxLevel] and "add" gives
 * +4, +8 or +12 with equal chance. `random` is the 15-bit source rand. */
export function rollItemDrops(
  rules: readonly ItemDropRule[],
  monster: { definition: number; level: number; map: number },
  items: ReadonlyMap<number, Readonly<ItemDefinition>>,
  random: () => number,
  excellentRange?: ExcellentOptionRange,
): RolledItem[] {
  const drops: RolledItem[] = [];
  for (const r of rules) {
    if (
      r.rate === 0 ||
      (r.dropMap !== null && r.dropMap !== monster.map) ||
      (r.exceptMap !== null && r.exceptMap === monster.map) ||
      (r.monster !== null && r.monster !== monster.definition) ||
      (r.minMonsterLevel !== null && monster.level < r.minMonsterLevel) ||
      (r.maxMonsterLevel !== null && monster.level > r.maxMonsterLevel)
    )
      continue;
    if (random() % 1000 >= r.rate) continue;
    const metadata = items.get(r.group * 32 + r.index);
    if (!metadata) throw Error("Item drop row names an unknown item");
    const level = r.minLevel + (r.maxLevel > r.minLevel ? random() % (r.maxLevel - r.minLevel + 1) : 0),
      option = r.add ? 1 + (random() % 3) : 0,
      excellent = r.excellent === 1 ? excellentDropOptions(random, excellentRange) : r.excellent;
    drops.push(
      Object.freeze({
        definition: metadata.id,
        level,
        durability: dropBaseDurability(metadata, level, excellent),
        skill: r.skill,
        luck: r.luck,
        option,
        excellent,
        serial: metadata.serial,
      }),
    );
  }
  return drops;
}
