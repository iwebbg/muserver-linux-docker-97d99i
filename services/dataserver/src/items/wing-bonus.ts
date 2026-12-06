/** CItem::PlusSpecial AT_PLUS_WING_MAXLIFE / AT_PLUS_WING_MAXMANA (UserCalc.cpp gObjCalCharacter AddLife/AddMana):
 * a worn second-generation wing (12/3..6, ids 387..390) with the 0x01 / 0x02 excellent bit adds 50 + 5 * item level
 * to the maximum Life / Mana. The durability does not matter (PlusSpecial has no wear penalty). */
export function wingBonus(inventory: Buffer) {
  if (inventory.length !== 760) return { life: 0, mana: 0 };
  const at = 70,
    id = inventory[at]! | ((inventory[at + 7]! & 128) << 1);
  if (id < 387 || id > 390 || inventory[at + 1]! & 128) return { life: 0, mana: 0 };
  const flags = inventory[at + 7]!,
    value = 50 + ((inventory[at + 1]! >> 3) & 15) * 5;
  return { life: flags & 1 ? value : 0, mana: flags & 2 ? value : 0 };
}
/** The hero with MaxLife/MaxMana raised by the worn wing: the effective maximum every cap uses. */
export function withWingBonus<T extends { Inventory: Buffer; MaxLife: number; MaxMana: number }>(hero: T): T {
  const bonus = wingBonus(hero.Inventory);
  return bonus.life || bonus.mana
    ? { ...hero, MaxLife: hero.MaxLife + bonus.life, MaxMana: hero.MaxMana + bonus.mana }
    : hero;
}
