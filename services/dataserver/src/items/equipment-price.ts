import type { ItemDefinition } from "./catalog.ts";
const round = (gold: number) =>
  gold >= 1000 ? Math.trunc(gold / 100) * 100 : gold >= 100 ? Math.trunc(gold / 10) * 10 : gold;
/** CItem::Convert Option1 plus Include/public.h AT_SKILL_* values.
 * A shop's skill column is a request; it does not grant skills to every item. */
export function nativeWeaponSkill(metadata: Readonly<ItemDefinition>): number | null {
  const id = metadata.id;
  if (metadata.classes[3] && id === 18) return 23;
  if (metadata.classes[1]) {
    if (id >= 196 && id < 224) return 18;
    if ([4, 7, 8].includes(id)) return 21;
    if ([3, 6, 9, 11, 17, 100].includes(id)) return 20;
    if ([5, 10, 13, 14, 16, 96, 103, 104, 105].includes(id)) return 22;
    if (id === 12 || (id >= 34 && id < 64) || [65, 67, 68].includes(id)) return 19;
    if ([15, 69, 70].includes(id)) return 23;
  }
  if (metadata.classes[2] && id >= 128 && id < 160 && id !== 135 && id !== 143) return 24;
  return null;
}
/** ItemGetDurability: ordinary equipment0..11; ammo has separate pricing. */
export function equipmentDurability(metadata: Readonly<ItemDefinition>, level: number, excellent = 0): number | null {
  // OpenItemScript adds MagicDurability for groups0..5 before ItemGetDurability.
  const base = metadata.durability + (metadata.group <= 5 ? metadata.magicDurability : 0);
  if (
    metadata.group < 0 ||
    metadata.group > 11 ||
    [135, 143].includes(metadata.id) ||
    !Number.isInteger(level) ||
    level < 0 ||
    level > 11 ||
    base < 1 ||
    !Number.isInteger(excellent) ||
    excellent < 0 ||
    excellent > 63 ||
    (excellent !== 0 && !metadata.option)
  )
    return null;
  const value =
    base + (level < 5 ? level : level === 10 ? 17 : level === 11 ? 21 : level * 2 - 4) + (excellent ? 15 : 0);
  return value <= 255 ? value : null;
}
/** CItem::Value: equipment0..11. Skill adds150%, luck25%, additional1..4
 * adds60/140/280/560%, then each excellent bit doubles the value. Additional
 * bit64 is never excellent. Overflow and unreviewed additional5..7 refuse. */
export function equipmentPrice(
  metadata: Readonly<ItemDefinition>,
  flags: number,
  options: number,
  durability: number,
): { buy: number; sell: number } | null {
  if (
    !Number.isInteger(flags) ||
    flags < 0 ||
    flags > 255 ||
    !Number.isInteger(options) ||
    options < 0 ||
    options > 255 ||
    ((flags & 128) !== 0 && nativeWeaponSkill(metadata) === null)
  )
    return null;
  const level = (flags >> 3) & 15,
    additional = (flags & 3) + (options & 64 ? 4 : 0),
    excellent = options & 63,
    maximum = equipmentDurability(metadata, level, excellent);
  if (additional > 4) return null;
  if (!maximum || !Number.isInteger(durability) || durability < 0 || durability > maximum) return null;
  const extra = [0, 0, 0, 0, 0, 4, 10, 25, 45, 65, 95, 135][level]!,
    effective = metadata.level + level * 3 + extra + (excellent ? 25 : 0);
  let gold = 100 + Math.trunc(((40 + effective) * effective * effective) / 8);
  if (!Number.isSafeInteger(gold) || gold < 0 || gold > 0xffffffff) return null;
  if (metadata.group <= 6 && !metadata.twoHanded) gold = Math.trunc((gold * 80) / 100);
  if (flags & 128) gold += Math.trunc(Math.fround(Math.fround(gold) * 1.5));
  if (flags & 4) gold += Math.trunc((Math.fround(gold) * 25) / 100);
  if (additional) gold += Math.trunc((Math.fround(gold) * [0, 6, 14, 28, 56][additional]!) / 10);
  for (let bit = 1; bit <= 32; bit <<= 1) if (excellent & bit) gold *= 2;
  if (!Number.isSafeInteger(gold) || gold < 0 || gold > 0xffffffff) return null;
  let sell = Math.trunc(gold / 3);
  const wear = Math.fround(1 - Math.fround(durability / maximum));
  sell -= Math.trunc(sell * 0.6 * wear);
  return { buy: round(gold), sell: round(sell) };
}
/** Retain the narrower armor helpers used by callers checking that scope. */
export function armorDurability(metadata: Readonly<ItemDefinition>, level: number, excellent = 0) {
  return metadata.group >= 7 && metadata.group <= 11 ? equipmentDurability(metadata, level, excellent) : null;
}
export function armorPrice(metadata: Readonly<ItemDefinition>, flags: number, options: number, durability: number) {
  return metadata.group >= 7 && metadata.group <= 11 ? equipmentPrice(metadata, flags, options, durability) : null;
}
