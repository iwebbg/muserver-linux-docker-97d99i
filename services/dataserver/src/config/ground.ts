export interface GroundSettings {
  readonly lootingTime: number;
  readonly zenDuration: number;
}
export function readGroundSettings(env: NodeJS.ProcessEnv = {}): GroundSettings {
  const value = env.MU_LOOTING_TIME_SECONDS ?? "3";
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value)) || Number(value) > 3600)
    throw Error("Invalid MU_LOOTING_TIME_SECONDS");
  const zen = env.MU_ZEN_DURATION_SECONDS ?? "30";
  if (!/^\d+$/.test(zen) || !Number.isSafeInteger(Number(zen)) || Number(zen) > 3600)
    throw Error("Invalid MU_ZEN_DURATION_SECONDS");
  return Object.freeze({ lootingTime: Number(value), zenDuration: Number(zen) });
}
