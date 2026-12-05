export interface RestVitals {
  Life: number;
  MaxLife: number;
  Mana: number;
  MaxMana: number;
}
/** UserUseItem gObjRestPotionFill: ordinary3% every fifth resting second,
 * AddLife/AddMana and accessory options are zero in this admission scope. */
export function restVitals(hero: RestVitals) {
  if (
    ![hero.Life, hero.MaxLife, hero.Mana, hero.MaxMana].every(
      (n) => Number.isFinite(n) && n >= 0 && n <= 2147483647 && n === Math.fround(n),
    ) ||
    hero.Life <= 0 ||
    hero.MaxLife <= 0
  )
    throw Error("Unsupported resting vitals");
  const gain = (current: number, maximum: number) =>
    Math.min(maximum, Math.fround(current + Math.fround(Math.fround(maximum * 3) / 100)));
  return { Life: gain(hero.Life, hero.MaxLife), Mana: gain(hero.Mana, hero.MaxMana) };
}
