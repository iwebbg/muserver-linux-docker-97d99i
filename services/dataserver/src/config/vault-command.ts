export interface VaultCommandSettings {
  readonly enabled: boolean;
  readonly minLevel: number;
  readonly price: number;
  readonly maxBank: number;
  readonly onlyGm: boolean;
  readonly onlyVip: boolean;
  readonly minResets: number;
  readonly requiredCredits: number;
  /** Common.ini [Other] MaxZenInVault: the most Zen a vault holds and the most one transfer moves. */
  readonly maxZen: number;
}
/** VaultCommand fields from DTData/Commands.ini through validated .env.
 * RequiredCredits is the documented minimum, not a second currency debit. */
export function readVaultCommandSettings(env: NodeJS.ProcessEnv = {}): VaultCommandSettings {
  const values: NodeJS.ProcessEnv = {
    ...env,
    MU_VAULT_COMMAND_MAX_VAULTS: env.MU_VAULT_COMMAND_MAX_VAULTS ?? env.MU_VAULT_COMMAND_MAX_BANK,
  };
  const integer = (name: string, fallback: number, min: number, max: number) => {
    const value = values[name] ?? String(fallback);
    if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value)) || Number(value) < min || Number(value) > max)
      throw Error(`Invalid ${name}`);
    return Number(value);
  };
  return Object.freeze({
    enabled: integer("MU_VAULT_COMMAND_ENABLED", 1, 0, 1) === 1,
    minLevel: integer("MU_VAULT_COMMAND_MIN_LEVEL", 1, 1, 400),
    price: integer("MU_VAULT_COMMAND_PRICE", 100000, 0, 2000000000),
    maxBank: integer("MU_VAULT_COMMAND_MAX_VAULTS", 3, 1, 10),
    onlyGm: integer("MU_VAULT_COMMAND_ONLY_GM", 0, 0, 1) === 1,
    onlyVip: integer("MU_VAULT_COMMAND_ONLY_VIP", 0, 0, 1) === 1,
    minResets: integer("MU_VAULT_COMMAND_MIN_RESETS", 0, 0, 2147483647),
    requiredCredits: integer("MU_VAULT_COMMAND_REQUIRED_CREDITS", 0, 0, 2147483647),
    maxZen: integer("MU_MAX_ZEN_IN_VAULT", 100000000, 1, 2000000000),
  });
}
