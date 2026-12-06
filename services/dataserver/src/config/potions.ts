/** DTData/Common.ini [Heal] and [Mana] regeneration percents from .env. Life: apple, small, medium, large healing
 * potion (14/0..3); mana: small, medium, large mana potion (14/4..6). The defaults are the 97d source values; DarksTeam's Common.ini uses apple 10, small 20, medium 30, large 40. */
export interface PotionSettings {
  readonly life: readonly [number, number, number, number];
  readonly mana: readonly [number, number, number];
  /** Minimum milliseconds between two healing / mana potions of one player (0 = no limit). */
  readonly healDelayMs: number;
  readonly manaDelayMs: number;
}
export function readPotionSettings(env: NodeJS.ProcessEnv = {}): PotionSettings {
  const integer = (name: string, fallback: number, max: number) => {
    const value = env[name] ?? String(fallback);
    if (!/^\d+$/.test(value) || Number(value) > max) throw Error(`Invalid ${name}`);
    return Number(value);
  };
  return Object.freeze({
    life: Object.freeze([
      integer("MU_POTION_APPLE_PERCENT", 15, 100),
      integer("MU_POTION_SMALL_LIFE_PERCENT", 30, 100),
      integer("MU_POTION_MEDIUM_LIFE_PERCENT", 40, 100),
      integer("MU_POTION_LARGE_LIFE_PERCENT", 50, 100),
    ] as const),
    mana: Object.freeze([
      integer("MU_POTION_SMALL_MANA_PERCENT", 20, 100),
      integer("MU_POTION_MEDIUM_MANA_PERCENT", 30, 100),
      integer("MU_POTION_LARGE_MANA_PERCENT", 40, 100),
    ] as const),
    healDelayMs: integer("MU_POTION_HEAL_DELAY_MS", 150, 60000),
    manaDelayMs: integer("MU_POTION_MANA_DELAY_MS", 150, 60000),
  });
}
