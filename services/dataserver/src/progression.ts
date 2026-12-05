import { unsignedExperience, experienceThreshold } from "./experience.ts";
import type { CharacterSettings } from "./config/characters.ts";
export const progressionFields = [
  "cLevel",
  "Experience",
  "LevelUpPoint",
  "Life",
  "MaxLife",
  "Mana",
  "MaxMana",
] as const;
export interface ProgressionHero {
  Class: number;
  cLevel: number;
  Experience: number;
  LevelUpPoint: number;
  Vitality: number;
  Energy: number;
  Life: number;
  MaxLife: number;
  Mana: number;
  MaxMana: number;
}
/** gObjMonsterExpSingle's positive award + gObjLevelUp. One level, discarded
 * surplus, refill on level-up; operator point rates replace base5/7 constants. */
export function grantExperience(
  hero: ProgressionHero,
  amount: number,
  settings: CharacterSettings,
  preserveMana = false,
) {
  const integer = (n: number, max: number) => Number.isInteger(n) && n >= 0 && n <= max;
  if (
    ![0, 1, 16, 17, 32, 33, 48].includes(hero.Class) ||
    !integer(hero.cLevel, 400) ||
    hero.cLevel < 1 ||
    !integer(hero.LevelUpPoint, 2147483647) ||
    !integer(hero.Vitality, 32767) ||
    !integer(hero.Energy, 32767) ||
    !integer(amount, 2147483647) ||
    [hero.Life, hero.MaxLife, hero.Mana, hero.MaxMana].some((n) => !Number.isFinite(n) || n < 0 || n > 2147483647) ||
    !integer(settings.maxLevel, 400) ||
    settings.maxLevel < 1 ||
    settings.pointsPerLevel.length !== 4 ||
    settings.pointsPerLevel.some((n) => !integer(n, 255))
  )
    throw Error("Invalid progression state");
  const state = {
    ...Object.fromEntries(progressionFields.map((key) => [key, hero[key]])),
    Experience: unsignedExperience(hero.Experience),
  } as Pick<ProgressionHero, (typeof progressionFields)[number]>;
  const refuse = (reason: string) => ({ ok: false, reason, gained: 0, leveled: false, ...state });
  if (amount === 0) return refuse("no_experience");
  const experience = (state.Experience + amount) >>> 0,
    leveled = hero.cLevel < settings.maxLevel && (experience | 0) >= (experienceThreshold(hero.cLevel) | 0);
  if (!leveled)
    return {
      ok: true,
      reason: hero.cLevel >= settings.maxLevel ? "level_limit" : "experience",
      gained: amount,
      leveled: false,
      ...state,
      Experience: experience,
    };
  const points = state.LevelUpPoint + settings.pointsPerLevel[hero.Class >> 4]!;
  if (points > 2147483647) return refuse("points_overflow");
  const level = state.cLevel + 1,
    growth = [
      [15, 30, 60, 60, 1, 2, 1, 2],
      [25, 10, 110, 20, 2, 0.5, 3, 1],
      [20, 15, 80, 30, 1, 1.5, 2, 1.5],
      [26, 26, 110, 60, 1, 1, 2, 2],
    ][hero.Class >> 4]!;
  const maxLife = (hero.Vitality - growth[0]!) * growth[6]! + (level - 1) * growth[4]! + growth[2]!,
    maxMana = (hero.Energy - growth[1]!) * growth[7]! + (level - 1) * growth[5]! + growth[3]!;
  if (maxLife < 0 || maxMana < 0) return refuse("unsupported_health");
  return {
    ok: true,
    reason: "level_up",
    gained: amount,
    leveled: true,
    ...state,
    cLevel: level,
    Experience: experienceThreshold(hero.cLevel),
    LevelUpPoint: points,
    Life: maxLife,
    MaxLife: maxLife,
    Mana: preserveMana ? hero.Mana : maxMana,
    MaxMana: maxMana,
  };
}
