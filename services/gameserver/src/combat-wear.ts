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
