import { statFields, statStateFields, type StatHero } from "./add-stats.ts";
/** Source UserCalc gObjLevelUpPointAdd, restricted to supported0..3 and the
 * existing operator/stat-column cap. It has no AddCommand price/role gates. */
export function allocateStat(hero: StatHero, stat: number, maxStat: number) {
  if (
    !Number.isInteger(stat) ||
    stat < 0 ||
    stat > 3 ||
    !Number.isInteger(maxStat) ||
    maxStat < 1 ||
    maxStat > 32767 ||
    ![0, 1, 16, 17, 32, 33, 48].includes(hero.Class) ||
    statFields.some((f) => !Number.isInteger(hero[f]) || hero[f] < 0 || hero[f] > 32767) ||
    !Number.isInteger(hero.LevelUpPoint) ||
    hero.LevelUpPoint < 0 ||
    hero.LevelUpPoint > 2147483647 ||
    [hero.Life, hero.Mana, hero.MaxLife, hero.MaxMana].some((n) => !Number.isFinite(n) || n < 0 || n > 2147483647) ||
    !Number.isInteger(hero.Money) ||
    hero.Money < 0 ||
    hero.Money > 2147483647
  )
    throw Error("Invalid stat allocation state");
  const state = Object.fromEntries(statStateFields.map((f) => [f, hero[f]])) as Pick<
      StatHero,
      (typeof statStateFields)[number]
    >,
    field = statFields[stat]!,
    refuse = (reason: string) => ({ ok: false, reason, ...state });
  if (hero.Life <= 0) return refuse("dead");
  if (hero.LevelUpPoint < 1) return refuse("points");
  if (hero[field] >= maxStat) return refuse("stat_limit");
  const MaxLife = stat === 2 ? Math.fround(Math.fround(hero.MaxLife) + [1, 3, 2, 2][hero.Class >> 4]!) : hero.MaxLife,
    MaxMana = stat === 3 ? Math.fround(Math.fround(hero.MaxMana) + [2, 1, 1.5, 2][hero.Class >> 4]!) : hero.MaxMana;
  if (MaxLife > 2147483647 || MaxMana > 2147483647) return refuse("unsupported_health");
  return {
    ok: true,
    reason: "added",
    ...state,
    [field]: state[field] + 1,
    LevelUpPoint: state.LevelUpPoint - 1,
    MaxLife,
    MaxMana,
  };
}
