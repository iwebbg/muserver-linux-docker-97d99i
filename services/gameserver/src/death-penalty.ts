function unsignedExperience(n: number) {
  if (!Number.isInteger(n) || n < -2147483648 || n > 0xffffffff) throw Error("Invalid death experience");
  return n >>> 0;
}
function experienceThreshold(level: number) {
  const over = level - 255;
  return ((9 + level) * level * level * 10 + (level > 255 ? (9 + over) * over * over * 1000 : 0)) >>> 0;
}
/** Ordinary monster-kill branch of UserPk.cpp gObjUserDie. The source stores
 * Experience/Money as signed32 and PK as signed char. No event/PvP policy here.
 * Applied in the atomic lethal transaction; callers must not debit later. */
export function ordinaryDeathPenalty(
  hero: { cLevel: number; PkLevel: number; Experience: number; Money: number },
  warehouseMoney = 0,
) {
  const valid = (n: number, max: number) => Number.isInteger(n) && n >= 0 && n <= max;
  if (
    !valid(hero.cLevel, 400) ||
    hero.cLevel === 0 ||
    !valid(hero.PkLevel, 2147483647) ||
    !valid(hero.Money, 2147483647) ||
    !valid(warehouseMoney, 2147483647)
  )
    throw Error("Unsupported death penalty state");
  const experience = unsignedExperience(hero.Experience) | 0,
    pk = (hero.PkLevel << 24) >> 24,
    level = hero.cLevel;
  const rates = [
    [2, 4, 6, 8, 10],
    [2, 3, 5, 7, 8],
    [1, 2, 4, 5, 6],
    [1, 1, 3, 4, 5],
  ] as const;
  const band = level <= 150 ? 0 : level <= 220 ? 1 : level < 300 ? 2 : 3,
    column = pk <= 2 ? 0 : pk >= 6 ? 4 : pk - 2,
    experienceRate = level <= 5 ? 0 : rates[band]![column]!;
  const minimum = level === 1 ? 0 : experienceThreshold(level - 1) | 0,
    maximum = experienceThreshold(level) | 0;
  const experienceLoss = Math.trunc(Math.imul((maximum - minimum) | 0, experienceRate) / 100);
  let after = (experience - experienceLoss) | 0;
  if (after < minimum) after = minimum;
  // Literal source boundary: level200 matches none of its three branches.
  const moneyRate = level <= 99 ? 1 : level <= 199 ? 2 : level > 200 ? 3 : 0,
    moneyLoss = Math.trunc(hero.Money / 100) * moneyRate,
    warehouseLoss = Math.trunc(warehouseMoney / 100) * moneyRate;
  return Object.freeze({
    Experience: after >>> 0,
    Money: hero.Money - moneyLoss,
    WarehouseMoney: warehouseMoney - warehouseLoss,
    experienceRate,
    experienceLoss,
    moneyLoss,
    warehouseLoss,
  });
}
