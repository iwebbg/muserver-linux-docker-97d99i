export interface GameplaySettings {
  readonly maxLevel: number;
  readonly experienceRate: number;
  readonly itemDropPercent: number;
  /** DTData/TradeSystem.ini EnableTradeIn<map> = 0, as a list of map numbers. */
  readonly tradeDisabledMaps: readonly number[];
}
/** Common.ini MaxLevel and commonserver.cfg AddExperience/ItemDropPer.
 * Active durable progression and ordinary kill drops consume this policy. */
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
  const list = (name: string) => {
    const value = env[name] ?? "";
    if (value === "") return Object.freeze([] as number[]);
    const maps = value.split(",").map((part) => (/^\d+$/.test(part) ? Number(part) : NaN));
    if (maps.some((map) => !(map >= 0 && map <= 16)) || new Set(maps).size !== maps.length)
      throw Error(`Invalid ${name}`);
    return Object.freeze(maps);
  };
  return Object.freeze({
    maxLevel: integer("MU_MAX_LEVEL", 400, 1, 400),
    experienceRate: integer("MU_EXPERIENCE_RATE", 400, 0, 100000),
    itemDropPercent: integer("MU_ITEM_DROP_PERCENT", 70, 0, 100),
    tradeDisabledMaps: list("MU_TRADE_DISABLED_MAPS"),
  });
}
