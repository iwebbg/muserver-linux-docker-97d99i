import type { AddCommandSettings } from "./config/add-command.ts";
import { statCap } from "./config/stat-limits.ts";
export const statFields = ["Strength", "Dexterity", "Vitality", "Energy"] as const;
export const statStateFields = [...statFields, "LevelUpPoint", "Money", "Life", "Mana", "MaxLife", "MaxMana"] as const;
export interface StatHero {
  Class: number;
  cLevel: number;
  Strength: number;
  Dexterity: number;
  Vitality: number;
  Energy: number;
  LevelUpPoint: number;
  Money: number;
  Life: number;
  Mana: number;
  MaxLife: number;
  MaxMana: number;
  CtlCode: number;
  IsVip: number;
  VipExpirationTime: number;
}
/** Base maxima: user.cpp gObjSetCharacter + common/classdef.cpp. No heal,
 * equipment bonus, learned skill or combat award is granted here. */
export function addStats(hero: StatHero, stat: number, amount: number, policy: AddCommandSettings, now: number) {
  if (
    ![0, 1, 16, 17, 32, 33, 48].includes(hero.Class) ||
    !Number.isInteger(hero.cLevel) ||
    hero.cLevel < 1 ||
    hero.cLevel > 400 ||
    statFields.some((field) => !Number.isInteger(hero[field]) || hero[field] < 0 || hero[field] > 32767) ||
    !Number.isInteger(hero.LevelUpPoint) ||
    hero.LevelUpPoint < 0 ||
    hero.LevelUpPoint > 2147483647 ||
    !Number.isInteger(hero.Money) ||
    hero.Money < 0 ||
    hero.Money > 2000000000 ||
    [hero.Life, hero.Mana, hero.MaxLife, hero.MaxMana].some((n) => !Number.isFinite(n) || n < 0 || n > 2147483647) ||
    !Number.isInteger(stat) ||
    stat < 0 ||
    stat > 3 ||
    !Number.isInteger(amount) ||
    amount < 1 ||
    amount > 2147483647
  )
    throw Error("Invalid stat allocation state");
  const state = {
    Strength: hero.Strength,
    Dexterity: hero.Dexterity,
    Vitality: hero.Vitality,
    Energy: hero.Energy,
    LevelUpPoint: hero.LevelUpPoint,
    Money: hero.Money,
    Life: hero.Life,
    Mana: hero.Mana,
    MaxLife: hero.MaxLife,
    MaxMana: hero.MaxMana,
  };
  const field = statFields[stat]!,
    reason = !policy.enabled
      ? "disabled"
      : hero.cLevel < policy.minLevel
        ? "level"
        : policy.onlyGm && (!Number.isInteger(hero.CtlCode) || (hero.CtlCode & 8) === 0)
          ? "gm"
          : policy.onlyVip &&
              (hero.IsVip !== 1 || !Number.isInteger(hero.VipExpirationTime) || hero.VipExpirationTime <= now)
            ? "vip"
            : amount > policy.maxPoints
              ? "amount"
              : hero.LevelUpPoint < amount
                ? "points"
                : hero[field] + amount > statCap(policy, hero.Class, field)
                  ? "stat_limit"
                  : hero.Money < policy.price
                    ? "money"
                    : "added";
  if (reason !== "added") {
    // The policy value a refusal names, for the DarksTeam message text.
    const limit =
      reason === "level"
        ? policy.minLevel
        : reason === "money"
          ? policy.price
          : reason === "stat_limit"
            ? statCap(policy, hero.Class, field)
            : null;
    return { ok: false, reason, limit, ...state };
  }
  const next = {
    ...state,
    [field]: state[field] + amount,
    LevelUpPoint: state.LevelUpPoint - amount,
    Money: state.Money - policy.price,
  };
  // baseVitality,baseEnergy,baseLife,baseMana,levelLife,levelMana,vitLife,eneMana
  const growth = [
    [15, 30, 60, 60, 1, 2, 1, 2],
    [25, 10, 110, 20, 2, 0.5, 3, 1],
    [20, 15, 80, 30, 1, 1.5, 2, 1.5],
    [26, 26, 110, 60, 1, 1, 2, 2],
  ][hero.Class >> 4]!;
  next.MaxLife = (next.Vitality - growth[0]!) * growth[6]! + (hero.cLevel - 1) * growth[4]! + growth[2]!;
  next.MaxMana = (next.Energy - growth[1]!) * growth[7]! + (hero.cLevel - 1) * growth[5]! + growth[3]!;
  if (next.MaxLife < next.Life || next.MaxMana < next.Mana)
    return { ok: false, reason: "unsupported_health", ...state };
  return { ok: true, reason, ...next };
}
