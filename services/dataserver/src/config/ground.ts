export interface GroundSettings {
  readonly lootingTime: number;
}
export function readGroundSettings(env: NodeJS.ProcessEnv = {}): GroundSettings {
  const value = env.MU_LOOTING_TIME_SECONDS ?? "3";
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value)) || Number(value) > 3600)
    throw Error("Invalid MU_LOOTING_TIME_SECONDS");
  return Object.freeze({ lootingTime: Number(value) });
}
