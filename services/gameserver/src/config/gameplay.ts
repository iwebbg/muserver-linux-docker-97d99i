export interface GameplaySettings {
  readonly maxLevel: number;
  readonly experienceRate: number;
  readonly itemDropPercent: number;
  /** DTData/TradeSystem.ini EnableTradeIn<map> = 0, as a list of map numbers. */
  readonly tradeDisabledMaps: readonly number[];
  /** DTData/Party.ini [PartyExp]: experience percent for 2..5 members (index 0 = 2 members). `set` applies when
   * the party holds a Wizard, a Knight and an Elf line (SetPartyExp*). */
  /** DTData/VipSystem.ini BonusExp (added to the experience rate of an active VIP; 0 when the system is off). */
  readonly vipBonusExperience: number;
  readonly partyExperience: { readonly plain: readonly number[]; readonly set: readonly number[] };
}
export const DEFAULT_PARTY_EXPERIENCE = Object.freeze({
  plain: Object.freeze([120, 150, 170, 190]),
  set: Object.freeze([120, 200, 230, 260]),
});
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
  const percents = (prefix: string, defaults: readonly number[]) =>
    Object.freeze([2, 3, 4, 5].map((n, i) => integer(`${prefix}_${n}_PLAYERS`, defaults[i]!, 0, 1000)));
  return Object.freeze({
    maxLevel: integer("MU_MAX_LEVEL", 400, 1, 400),
    experienceRate: integer("MU_EXPERIENCE_RATE", 400, 0, 100000),
    itemDropPercent: integer("MU_ITEM_DROP_PERCENT", 70, 0, 100),
    tradeDisabledMaps: list("MU_TRADE_DISABLED_MAPS"),
    vipBonusExperience: integer("MU_VIP_ENABLED", 1, 0, 1) === 1 ? integer("MU_VIP_BONUS_EXP", 100, 0, 100000) : 0,
    partyExperience: Object.freeze({
      plain: percents("MU_PARTY_EXP", DEFAULT_PARTY_EXPERIENCE.plain),
      set: percents("MU_PARTY_SET_EXP", DEFAULT_PARTY_EXPERIENCE.set),
    }),
  });
}
