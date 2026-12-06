import { readdir } from "node:fs/promises";
import { readShopDocument } from "./shop-json.ts";
import { readItemDefinitions } from "./definition-json.ts";
export interface ItemDefinition {
  id: number;
  group: number;
  index: number;
  width: number;
  height: number;
  serial: boolean;
  option: boolean;
  drop: boolean;
  name: string;
  level: number;
  damageMin: number;
  damageMax: number;
  speed: number;
  durability: number;
  magicDurability: number;
  defense: number;
  magicDefense: number;
  blocking: number;
  walkSpeed: number;
  strength: number;
  agility: number;
  energy: number;
  requiredLevel: number;
  price: number;
  value: number;
  classes: readonly number[];
  resistances: readonly number[];
  twoHanded: boolean;
}
export interface ShopItem {
  definition: number;
  level: number;
  durability: number;
  skill: number;
  luck: number;
  option: number;
  excellent: number;
}
export interface ItemCatalog {
  definitions: ReadonlyMap<number, Readonly<ItemDefinition>>;
  shops: ReadonlyMap<number, readonly ShopItem[]>;
  /** Reads shop0..12.json again; every file is validated before the served stock changes. */
  reloadShops?: () => Promise<void>;
}
function records(text: string) {
  return text
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .map((line, i) => ({ line: line.replace(/\/\/.*$/, "").trim(), number: i + 1 }))
    .filter((row) => row.line);
}
function integer(token: string | undefined, max = 2147483647) {
  if (token === undefined || !/^\d+$/.test(token) || !Number.isSafeInteger(Number(token)) || Number(token) > max)
    throw Error("Invalid item script number");
  return Number(token);
}
/** zzzitem.cpp OpenItemScript: six numeric prefix columns, quoted name, group-specific attributes. */
export function parseItems(text: string) {
  const definitions = new Map<number, Readonly<ItemDefinition>>();
  let group: number | null = null;
  for (const row of records(text)) {
    if (group === null) {
      group = integer(row.line, 15);
      continue;
    }
    if (row.line === "end") {
      group = null;
      continue;
    }
    const match = /^([\d\s]+)"([^"\r\n]{1,63})"\s+([\d\s]+)$/.exec(row.line);
    if (!match) throw Error(`Invalid item row ${row.number}`);
    const prefix = match[1]!
        .trim()
        .split(/\s+/)
        .map((v) => integer(v)),
      suffix = match[3]!
        .trim()
        .split(/\s+/)
        .map((v) => integer(v));
    const expected =
      group <= 5
        ? 12
        : group === 6
          ? 9
          : group <= 11
            ? 10
            : group === 12
              ? 12
              : group === 13
                ? 10
                : group === 14
                  ? 2
                  : 8;
    if (prefix.length !== 6 || suffix.length !== expected)
      throw Error(`Invalid item column count at row ${row.number}`);
    const [index, width, height, serial, option, drop] = prefix;
    if (
      index! > 31 ||
      width! < 1 ||
      width! > 8 ||
      height! < 1 ||
      height! > 8 ||
      [serial, option, drop].some((n) => n !== 0 && n !== 1)
    )
      throw Error(`Invalid item metadata at row ${row.number}`);
    const id = group * 32 + index!;
    if (definitions.has(id)) throw Error("Duplicate item definition");
    const item: ItemDefinition = {
      id,
      group,
      index: index!,
      width: width!,
      height: height!,
      serial: !!serial,
      option: !!option,
      drop: !!drop,
      name: match[2]!,
      level: 0,
      damageMin: 0,
      damageMax: 0,
      speed: 0,
      durability: 0,
      magicDurability: 0,
      defense: 0,
      magicDefense: 0,
      blocking: 0,
      walkSpeed: 0,
      strength: 0,
      agility: 0,
      energy: 0,
      requiredLevel: 0,
      price: 0,
      value: 0,
      classes: [],
      resistances: [],
      twoHanded: group <= 5 && width! >= 2,
    };
    let at = 0;
    const take = () => suffix[at++]!;
    if (group <= 5) {
      item.level = take();
      item.damageMin = take();
      item.damageMax = take();
      item.speed = take();
      item.durability = take();
      item.magicDurability = take();
      item.strength = take();
      item.agility = take();
    } else if (group <= 11) {
      item.level = take();
      item.defense = take();
      if (group === 6) item.blocking = item.level;
      else if (group <= 9) item.magicDefense = take();
      else if (group === 10) item.speed = take();
      else item.walkSpeed = take();
      item.durability = take();
      item.strength = take();
      item.agility = take();
    } else if (group === 12) {
      item.level = take();
      item.defense = take();
      item.durability = take();
      item.requiredLevel = take();
      item.energy = take();
      item.strength = take();
      item.agility = take();
      item.price = take();
    } else if (group === 13) {
      item.level = take();
      item.requiredLevel = item.level;
      item.durability = take();
      item.resistances = Object.freeze([take(), take(), take(), take()]);
    } else if (group === 14) {
      item.value = take();
      item.level = take();
      item.durability = 1;
    } else {
      item.level = take();
      item.requiredLevel = take();
      item.energy = take();
      item.price = take();
      item.damageMin = item.level;
      item.damageMax = item.level + Math.trunc(item.level / 2);
    }
    if (group !== 14) {
      item.classes = Object.freeze([take(), take(), take(), take()]);
      if (item.classes.some((n) => n > 2)) throw Error("Unsupported item class");
    }
    definitions.set(id, Object.freeze(item));
  }
  if (group !== null || definitions.size === 0) throw Error("Incomplete item script");
  return definitions;
}
/** DarksTeam shops append excellent as column8; do not silently treat it as the next row. */
export function parseShop(text: string, definitions: ItemCatalog["definitions"]) {
  const items: ShopItem[] = [];
  let ended = false;
  for (const row of records(text)) {
    if (ended) throw Error("Shop data after end");
    if (row.line === "end") {
      ended = true;
      continue;
    }
    const v = row.line.split(/\s+/).map((x) => integer(x));
    if (v.length !== 8) throw Error("DarksTeam shop requires eight columns");
    const [group, index, level, durability, skill, luck, option, excellent] = v;
    const definition = group! * 32 + index!;
    if (
      group! > 15 ||
      index! > 31 ||
      level! > 15 ||
      durability! > 255 ||
      skill! > 1 ||
      luck! > 1 ||
      option! > 7 ||
      excellent! > 63 ||
      !definitions.has(definition)
    )
      throw Error("Invalid shop item");
    if (items.length >= 120) throw Error("Shop item limit");
    items.push(
      Object.freeze({
        definition,
        level: level!,
        durability: durability!,
        skill: skill!,
        luck: luck!,
        option: option!,
        excellent: excellent!,
      }),
    );
  }
  if (!ended) throw Error("Incomplete shop script");
  return Object.freeze(items);
}
export async function readItemCatalog(
  directory: string,
  shopsDirectory = "config/shops",
  itemsDirectory = "config/items",
): Promise<ItemCatalog> {
  const definitions = await readItemDefinitions(itemsDirectory),
    shops = new Map<number, readonly ShopItem[]>();
  for (const name of await readdir(shopsDirectory))
    if (name.endsWith(".json") && !/^shop(?:[0-9]|1[0-2])\.json$/.test(name))
      throw Error(`Unexpected shop file: ${name}`);
  for (let id = 0; id <= 12; id++) shops.set(id, await readShopDocument(shopsDirectory, id, definitions));
  return {
    definitions,
    shops,
    reloadShops: async () => {
      const fresh = new Map<number, readonly ShopItem[]>();
      for (let id = 0; id <= 12; id++) fresh.set(id, await readShopDocument(shopsDirectory, id, definitions));
      for (const [id, items] of fresh) shops.set(id, items);
    },
  };
}
