import type { StatLimit } from "./stat-limits.ts";
export interface AddCommandSettings {
  readonly enabled: boolean;
  readonly minLevel: number;
  readonly price: number;
  readonly maxPoints: number;
  readonly maxStat: number;
  readonly onlyGm: boolean;
  readonly onlyVip: boolean;
  /** Character.ini per-class stat maxima (config/commands/CharacterStatLimits.json); empty = MU_MAX_STAT for all. */
  readonly classLimits?: ReadonlyMap<number, StatLimit>;
}
/** DTData/Commands.ini AddCommand and Common.ini Other/65kMaxStats=0.
 * The public smallint stat columns retain their signed32767 bound. */
export function readAddCommandSettings(env: NodeJS.ProcessEnv = {}): AddCommandSettings {
  const integer = (name: string, fallback: number, min: number, max: number) => {
    const text = env[name] ?? String(fallback);
    if (!/^\d+$/.test(text) || !Number.isSafeInteger(Number(text)) || Number(text) < min || Number(text) > max)
      throw Error(`Invalid ${name}`);
    return Number(text);
  };
  return Object.freeze({
    enabled: integer("MU_ADD_COMMAND_ENABLED", 1, 0, 1) === 1,
    minLevel: integer("MU_ADD_COMMAND_MIN_LEVEL", 50, 1, 400),
    price: integer("MU_ADD_COMMAND_PRICE", 100000, 0, 2000000000),
    maxPoints: integer("MU_ADD_COMMAND_MAX_POINTS", 1000, 1, 32767),
    maxStat: integer("MU_MAX_STAT", 32767, 1, 32767),
    onlyGm: integer("MU_ADD_COMMAND_ONLY_GM", 0, 0, 1) === 1,
    onlyVip: integer("MU_ADD_COMMAND_ONLY_VIP", 0, 0, 1) === 1,
  });
}
