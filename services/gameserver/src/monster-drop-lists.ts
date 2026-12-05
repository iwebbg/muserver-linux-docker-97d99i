import type { ItemDefinition } from "./items/definitions.ts";
import { legacyCombatRandom } from "./normal-combat.ts";
export interface DropTemplate {
  readonly definition: number;
  readonly level: number;
  readonly durability: number;
}
export interface DropListSettings {
  readonly devilSquareEnabled: boolean;
  readonly eyesRate: number;
  readonly keyRate: number;
}
/** Reference rand is15-bit; keep rejected candidates and overwritten rolls. */
export function dropRoll(random: () => number, size: number) {
  const n = random();
  if (!Number.isInteger(n) || n < 0 || n > 32767 || !Number.isInteger(size) || size < 1)
    throw Error("Invalid drop random state");
  return n % size;
}
/** zzzItemLevel deliberately ignores MondownFlag. */
export function rareDropLevel(item: Readonly<ItemDefinition> | undefined, monsterLevel: number) {
  return !!item && item.level !== 255 && item.level !== 0 && item.level < Math.max(0, monsterLevel);
}
/** Actual GetLevelItem branches, including pre-checks before ring/orb RNG. */
export function ordinaryDropLevel(
  item: Readonly<ItemDefinition> | undefined,
  monsterLevel: number,
  random = legacyCombatRandom,
) {
  const level = Math.max(0, monsterLevel);
  if (!item || !item.drop || item.level === 255 || item.level === 0) return -1;
  if (item.group === 14) return item.index !== 15 && item.level >= level - 8 && item.level <= level ? 0 : -1;
  if (item.id === 426 || item.id === 395) {
    if (dropRoll(random, 10) !== 0) return -1;
    return Math.min(item.id === 426 ? 5 : 6, Math.max(0, Math.trunc(level / 10) - 1));
  }
  if (item.level < level - 15 || item.level > level) return -1;
  return item.group === 15 ? 0 : Math.trunc((level - item.level) / 3);
}
/** ItemGetDurability (all groups), not a shop price or generated item's
 * current-durability fallback. Common pool InsertItem explicitly uses this. */
export function dropBaseDurability(item: Readonly<ItemDefinition>, level: number, excellent = 0) {
  if ([432, 433, 469].includes(item.id)) return 128;
  return (
    item.durability +
    (item.group <= 5 ? item.magicDurability : 0) +
    (level < 5 ? level : level === 10 ? 17 : level === 11 ? 21 : level * 2 - 4) +
    ((item.id < 387 || item.id > 390) && excellent ? 15 : 0)
  );
}
function validInput(level: number, maxLevel: number) {
  if (!Number.isInteger(level) || !Number.isInteger(maxLevel) || maxLevel < 0 || maxLevel > 2147483647)
    throw Error("Invalid drop list state");
}
/** MonsterItemMng::gObjGiveItemSearch. Existing per-level rows are shared
 * across monster classes; even an already-full list consumes one iteration. */
export function buildCommonDropList(
  items: ReadonlyMap<number, Readonly<ItemDefinition>>,
  level: number,
  maxLevel: number,
  settings: DropListSettings,
  random = legacyCombatRandom,
  existing: readonly DropTemplate[] = [],
) {
  validInput(level, maxLevel);
  if (
    typeof settings.devilSquareEnabled !== "boolean" ||
    ![settings.eyesRate, settings.keyRate].every((n) => Number.isInteger(n) && n >= 1 && n <= 2147483647) ||
    existing.length > 1000
  )
    throw Error("Invalid drop list settings");
  const rows = [...existing];
  if (level < 0 || level >= 150) return Object.freeze(rows);
  let inserted = 0;
  const insert = (id: number, itemLevel: number) => {
    if (rows.length >= 1000) return false;
    const item = items.get(id);
    if (!item) throw Error("Missing drop item metadata");
    const durability =
      id === 426
        ? 100 + dropRoll(random, 100)
        : dropBaseDurability(item, 0) === 0
          ? 0
          : dropBaseDurability(item, itemLevel);
    rows.push(Object.freeze({ definition: id, level: itemLevel, durability }));
    inserted++;
    return true;
  };
  const balls = [7, 8, 9, 10, 11, 12, 13, 14, 16, 17, 18, 19] as const;
  for (let tries = 0; tries < 3000000; tries++) {
    let group, index;
    let repeats = 0;
    do {
      if (++repeats > 3000000) throw Error("Drop candidate random source does not progress");
      if (dropRoll(random, 50) === 0) {
        if (dropRoll(random, 2) === 0) {
          group = 12;
          index = balls[dropRoll(random, 12)]!;
        } else {
          group = 15;
          index = dropRoll(random, 32);
        }
      } else {
        group = dropRoll(random, 16);
        index = dropRoll(random, 32);
      }
    } while (group === 13 && index === 3);
    const id = group * 32 + index,
      item = items.get(id),
      rare =
        (group === 13 && index < 8) ||
        (group === 14 && [9, 10, 13, 14, 16, 17, 18, 22].includes(index)) ||
        id === 399 ||
        id === 430;
    if (rare) {
      let probability = dropRoll(random, 8),
        devil = false;
      if (id === 399) probability = dropRoll(random, 4);
      if (id === 465) {
        probability = dropRoll(random, settings.eyesRate);
        devil = true;
        if (!settings.devilSquareEnabled) probability = 1;
      }
      if (id === 466) {
        probability = dropRoll(random, settings.keyRate);
        devil = true;
        if (!settings.devilSquareEnabled) probability = 1;
      }
      if (probability === 0) {
        if (devil) {
          if (dropRoll(random, 5) !== 0) {
            const itemLevel = level < 16 ? 0 : level < 41 ? 1 : level < 55 ? 2 : level < 67 ? 3 : 4;
            if (itemLevel !== 0 && insert(id, itemLevel) && inserted >= 1000) return Object.freeze(rows);
          }
        } else if (rareDropLevel(item, level) && insert(id, 0) && inserted >= 1000) return Object.freeze(rows);
      }
    } else {
      let itemLevel = ordinaryDropLevel(item, level, random);
      if (itemLevel >= 0) {
        let allowed = true;
        if (id !== 426 && id !== 395) {
          if (itemLevel > maxLevel) allowed = false;
          else {
            if (group === 12) itemLevel = 0;
            if (id === 135 || id === 143) itemLevel = 0;
          }
        }
        if (allowed && insert(id, itemLevel) && inserted >= 1000) return Object.freeze(rows);
      }
    }
    if (rows.length >= 1000) return Object.freeze(rows);
  }
  // The supplied reference adds this bounded guard to the binary's outer loop.
  return Object.freeze(rows);
}
/** UserInventory gObjGiveItemWarehouseSearch. It fills sequential CItem slots,
 * without footprint placement. Most records retain constructor durability0. */
export function buildExcellentDropList(
  items: ReadonlyMap<number, Readonly<ItemDefinition>>,
  monsterLevel: number,
  maxLevel: number,
  random = legacyCombatRandom,
) {
  validInput(monsterLevel, maxLevel);
  const rows: DropTemplate[] = [],
    level = monsterLevel - 25;
  if (level <= 0) return Object.freeze(rows);
  const insert = (id: number) => {
    const item = items.get(id);
    if (!item) throw Error("Missing warehouse item metadata");
    rows.push(Object.freeze({ definition: id, level: 0, durability: id === 469 ? 128 : 0 }));
    return rows.length >= 76;
  };
  for (let n = 0; n < 256; n++) {
    const group = dropRoll(random, 40) === 0 ? 15 : dropRoll(random, 16),
      index = dropRoll(random, 32),
      id = group * 32 + index;
    if (id === 419) continue;
    const rare =
      (group === 13 && index < 8) || (group === 14 && [9, 10, 13, 14, 16, 17, 18].includes(index)) || id === 399;
    if (rare) {
      let probability = dropRoll(random, 8);
      if (id === 399) probability = dropRoll(random, 5);
      if (id === 465 || id === 466) probability = 1;
      if (probability === 0 && rareDropLevel(items.get(id), level) && insert(id)) break;
    } else {
      const itemLevel = ordinaryDropLevel(items.get(id), level, random);
      if (itemLevel >= 0 && (id === 426 || id === 395 || itemLevel <= maxLevel) && insert(id)) break;
    }
  }
  return Object.freeze(rows);
}
