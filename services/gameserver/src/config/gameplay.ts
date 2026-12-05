export interface GameplaySettings {
  readonly maxLevel: number;
  readonly experienceRate: number;
  readonly itemDropPercent: number;
}
/** Common.ini MaxLevel and commonserver.cfg AddExperience/ItemDropPer.
 * Progression/drop consumers belong to M6; configuration alone grants no rewards. */
export function readGameplaySettings(env: NodeJS.ProcessEnv = {}): GameplaySettings {
  const integer = (name: string, fallback: number, minimum: number, maximum: number) => {
    const value = env[name] ?? String(fallback);
    if (
      !/^\d+$/.test(value) ||
      !Number.isSafeInteger(Number(value)) ||
      Number(value) < minimum ||
      Number(value) > maximum
    )
      throw Error(`Invalid ${name}`);
    return Number(value);
  };
  return Object.freeze({
    maxLevel: integer("MU_MAX_LEVEL", 400, 1, 400),
    experienceRate: integer("MU_EXPERIENCE_RATE", 400, 0, 100000),
    itemDropPercent: integer("MU_ITEM_DROP_PERCENT", 70, 0, 100),
  });
}
