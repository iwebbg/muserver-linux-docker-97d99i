import type { ItemDefinition } from "./catalog.ts";
const round = (gold: number) =>
  gold >= 1000 ? Math.trunc(gold / 100) * 100 : gold >= 100 ? Math.trunc(gold / 10) * 10 : gold;
/** common/zzzitem.cpp ItemGetDurability, ordinary non-excellent armor7..11. */
export function armorDurability(metadata: Readonly<ItemDefinition>, level: number): number | null {
  if (
    metadata.group < 7 ||
    metadata.group > 11 ||
    !Number.isInteger(level) ||
    level < 0 ||
    level > 11 ||
    metadata.durability < 1
  )
    return null;
  const value = metadata.durability + (level < 5 ? level : level === 10 ? 17 : level === 11 ? 21 : level * 2 - 4);
  return value <= 255 ? value : null;
}
/** CItem::Value: plain/luck armor only. Skills/additional/excellent remain unpriced.
 * Buy/sell round independently; sell wear uses native float32 percentage. */
export function armorPrice(metadata: Readonly<ItemDefinition>, flags: number, options: number, durability: number) {
  if (!Number.isInteger(flags) || flags < 0 || flags > 255 || (flags & 131) !== 0 || (options & 127) !== 0) return null;
  const level = (flags >> 3) & 15,
    maximum = armorDurability(metadata, level);
  if (!maximum || !Number.isInteger(durability) || durability < 0 || durability > maximum) return null;
  const extra = [0, 0, 0, 0, 0, 4, 10, 25, 45, 65, 95, 135][level]!,
    effective = metadata.level + level * 3 + extra;
  let gold = 100 + Math.trunc(((40 + effective) * effective * effective) / 8);
  if (flags & 4) gold += Math.trunc((Math.fround(gold) * 25) / 100);
  if (!Number.isSafeInteger(gold) || gold < 0 || gold > 0xffffffff) return null;
  let sell = Math.trunc(gold / 3);
  const wear = Math.fround(1 - Math.fround(durability / maximum));
  sell -= Math.trunc(sell * 0.6 * wear);
  return { buy: round(gold), sell: round(sell) };
}
