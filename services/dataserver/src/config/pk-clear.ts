export interface PkClearSettings {
  readonly enabled: boolean;
  readonly minLevel: number;
  readonly price: number;
  readonly zenFormula: number;
  readonly onlyGm: boolean;
  readonly onlyVip: boolean;
}
/** DTData/Commands.ini PKClearCommand fields through Linux environment variables. */
export function readPkClearSettings(env: NodeJS.ProcessEnv = {}): PkClearSettings {
  const n = (name: string, fallback: number, min: number, max: number) => {
    const value = env[name] ?? String(fallback);
    if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value)) || Number(value) < min || Number(value) > max)
      throw Error(`Invalid ${name}`);
    return Number(value);
  };
  return Object.freeze({
    enabled: n("MU_PK_CLEAR_COMMAND_ENABLED", 1, 0, 1) === 1,
    minLevel: n("MU_PK_CLEAR_COMMAND_MIN_LEVEL", 100, 1, 400),
    price: n("MU_PK_CLEAR_COMMAND_PRICE", 100000, 0, 2000000000),
    zenFormula: n("MU_PK_CLEAR_COMMAND_ZEN_FORMULA", 0, 0, 2),
    onlyGm: n("MU_PK_CLEAR_COMMAND_ONLY_GM", 0, 0, 1) === 1,
    onlyVip: n("MU_PK_CLEAR_COMMAND_ONLY_VIP", 0, 0, 1) === 1,
  });
}
