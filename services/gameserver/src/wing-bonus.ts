/** CItem::PlusSpecial AT_PLUS_WING_MAXLIFE / AT_PLUS_WING_MAXMANA (UserCalc.cpp gObjCalCharacter AddLife/AddMana):
 * a worn second-generation wing (12/3..6, ids 387..390) with the 0x01 / 0x02 excellent bit adds 50 + 5 * item level
 * to the maximum Life / Mana. The durability does not matter (PlusSpecial has no wear penalty). Same rule as the
 * DataServer's items/wing-bonus.ts. */
export function wingBonus(inventory: string) {
  const bytes = Buffer.from(inventory.slice(140, 160), "hex"),
    id = bytes.length === 10 ? bytes[0]! | ((bytes[7]! & 128) << 1) : 0;
  if (id < 387 || id > 390 || bytes[1]! & 128) return { life: 0, mana: 0 };
  const value = 50 + ((bytes[1]! >> 3) & 15) * 5;
  return { life: bytes[7]! & 1 ? value : 0, mana: bytes[7]! & 2 ? value : 0 };
}
/** The hero with MaxLife/MaxMana raised by the worn wing: the effective maximum every cap uses. */
export function withWingBonus<T extends { Inventory: string; MaxLife: number; MaxMana: number }>(hero: T): T {
  const bonus = wingBonus(hero.Inventory);
  return bonus.life || bonus.mana
    ? { ...hero, MaxLife: hero.MaxLife + bonus.life, MaxMana: hero.MaxMana + bonus.mana }
    : hero;
}
/** GCReFillSend(.., 0xFE) for Life and GCManaSend(.., 0xFE): the client's maximum Life / Mana / AG bars. */
export function maximumPackets(hero: { MaxLife: number; MaxMana: number; Inventory: string }, maxAbility: number) {
  const effective = withWingBonus(hero),
    life = Buffer.from([0xc1, 7, 0x26, 0xfe, 0, 0, 0]),
    mana = Buffer.from([0xc1, 8, 0x27, 0xfe, 0, 0, 0, 0]);
  life.writeUInt16BE(Math.trunc(effective.MaxLife) & 65535, 4);
  mana.writeUInt16BE(Math.trunc(effective.MaxMana) & 65535, 4);
  mana.writeUInt16BE(maxAbility & 65535, 6);
  return [life, mana];
}
