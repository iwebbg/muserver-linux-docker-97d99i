export interface VaultCommandSettings {
  readonly enabled: boolean;
  readonly minLevel: number;
  readonly price: number;
  readonly maxBank: number;
}
/** Supported VaultCommand policy from DTData/Commands.ini; advanced GM/VIP,
 * reset/credit restrictions remain separate, not silently parsed and ignored. */
export function readVaultCommandSettings(env: NodeJS.ProcessEnv = {}): VaultCommandSettings {
  const integer = (name: string, fallback: number, min: number, max: number) => {
    const value = env[name] ?? String(fallback);
    if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value)) || Number(value) < min || Number(value) > max)
      throw Error(`Invalid ${name}`);
    return Number(value);
  };
  return Object.freeze({
    enabled: integer("MU_VAULT_COMMAND_ENABLED", 1, 0, 1) === 1,
    minLevel: integer("MU_VAULT_COMMAND_MIN_LEVEL", 1, 1, 400),
    price: integer("MU_VAULT_COMMAND_PRICE", 100000, 0, 2000000000),
    maxBank: integer("MU_VAULT_COMMAND_MAX_BANK", 3, 1, 10),
  });
}
