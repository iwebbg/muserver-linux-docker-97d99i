import type { ItemDefinition } from "./items/definitions.ts";
import type { CombatProfile } from "./combat-profile.ts";
/** Source gObjWeaponDurDown physical attack branch. left4/17 is deliberately
 * absent from the source bow-wear branch, though its ammo consumption is active. */
export function normalWearSlot(profile: CombatProfile, Class: number, random: () => number): number | null {
  const r = profile.items[0]?.definition ?? -1,
    l = profile.items[1]?.definition ?? -1,
    base = Class >> 4;
  if ((base === 1 || base === 3) && r >= 0 && r < 128 && l >= 0 && l < 128) {
    const value = random();
    if (!Number.isInteger(value) || value < 0 || value > 32767) throw Error("Invalid wear random source");
    return value % 2 === 0 ? 1 : 0;
  }
  if (l >= 128 && l < 135) return 1;
  if ((r >= 136 && r < 143) || (r >= 144 && r < 160) || (r >= 0 && r < 128) || (r >= 160 && r < 192)) return 0;
  return null;
}
/** CItem::Normal/Bow/StaffWeaponDurabilityDown: the transient counter is WORD,
 * crossing its threshold resets it, losing the excess, and wears exactly1. */
export function weaponWearStep(
  item: NonNullable<CombatProfile["items"][number]>,
  durability: number,
  counter: number,
  targetDefense: number,
) {
  if (
    ![durability, counter, targetDefense].every((n) => Number.isInteger(n) && n >= 0) ||
    durability > 255 ||
    counter > 65535 ||
    targetDefense > 2147483647
  )
    throw Error("Invalid weapon wear state");
  if (durability === 0) return Object.freeze({ counter, wear: false });
  const staff = item.definition >= 160 && item.definition < 192,
    bow = item.definition >= 128 && item.definition < 160;
  const base = staff ? Math.trunc(item.magic / 2) + item.level * 2 : item.magic;
  if (!staff && !bow && base === 0) return Object.freeze({ counter, wear: false });
  const divisor = base + Math.trunc(base / (staff ? 3 : 2)) + (staff ? item.additionalMagic : item.additionalDamage);
  if (divisor === 0) return Object.freeze({ counter, wear: false });
  const next = (counter + Math.trunc((staff ? targetDefense : Math.imul(targetDefense, 2)) / divisor)) & 65535,
    wear = next > (staff ? 1050 : bow ? 780 : 564);
  return Object.freeze({ counter: wear ? 0 : next, wear });
}

/** gObjArmorRandomDurDown draws one of seven positions even when empty. Weapons
 * cannot be worn by this path; either hand must contain a shield. */
export function armorWearSlot(profile: CombatProfile, random: () => number): number | null {
  const slot = random();
  if (!Number.isInteger(slot) || slot < 0 || slot > 32767) throw Error("Invalid armor random source");
  const at = slot % 7,
    item = profile.items[at];
  if (
    !item ||
    (at < 2 && (item.definition < 192 || item.definition >= 224)) ||
    item.definition === 135 ||
    item.definition === 143
  )
    return null;
  return at;
}
/** CItem ArmorDurabilityDown: uses original defense, current additional option
 * and the first allowed class, not the class actually wearing the item. */
export function armorWearStep(
  item: NonNullable<CombatProfile["items"][number]>,
  definition: Readonly<ItemDefinition>,
  durability: number,
  counter: number,
  damageMin: number,
) {
  if (
    ![durability, counter, damageMin].every((n) => Number.isInteger(n) && n >= 0) ||
    durability > 255 ||
    counter > 65535 ||
    damageMin > 2147483647 ||
    item.definition !== definition.id ||
    definition.group < 6 ||
    definition.group > 11
  )
    throw Error("Invalid armor wear state");
  const shield = definition.group === 6,
    bonus = item.level * 3 + (item.level >= 10 ? (item.level - 9) * 2 - 1 : 0),
    defense = definition.defense ? (definition.defense + (shield ? item.level : bonus)) & 65535 : 0;
  if (durability === 0 || defense === 0) return Object.freeze({ counter, wear: false });
  const classes = definition.classes,
    factor = shield ? 5 : classes[0] || classes[1] ? 3 : classes[2] ? 2 : classes[3] ? 7 : 0,
    divisor = defense * factor + (shield ? item.additionalBlocking : item.additionalDefense),
    gain = factor === 0 ? 0 : Math.trunc(damageMin / divisor),
    next = (counter + gain) & 65535,
    wear = next > 69;
  return Object.freeze({ counter: wear ? 0 : next, wear });
}
