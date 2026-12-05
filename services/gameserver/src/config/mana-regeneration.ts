export interface ManaRegenerationSettings {
  readonly enabled: boolean;
}
export function readManaRegenerationSettings(env: NodeJS.ProcessEnv = {}): ManaRegenerationSettings {
  const value = env.MU_MANA_REGEN_ENABLED ?? "1";
  if (!/^[01]$/.test(value)) throw Error("Invalid MU_MANA_REGEN_ENABLED");
  return Object.freeze({ enabled: value === "1" });
}
