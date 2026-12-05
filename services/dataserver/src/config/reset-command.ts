export interface ResetCommandSettings {
  readonly enabled: boolean;
}
/** DTData/Commands.ini ResetCommand.Enable. Rules themselves live in operator JSON. */
export function readResetCommandSettings(env: NodeJS.ProcessEnv = {}): ResetCommandSettings {
  const value = env.MU_RESET_COMMAND_ENABLED ?? "1";
  if (value !== "0" && value !== "1") throw Error("Invalid MU_RESET_COMMAND_ENABLED");
  return Object.freeze({ enabled: value === "1" });
}

/** DTData/Commands.ini GrandResetCommand.Enable; independent from ResetCommand. */
export function readGrandResetCommandSettings(env: NodeJS.ProcessEnv = {}): ResetCommandSettings {
  const value = env.MU_GRAND_RESET_COMMAND_ENABLED ?? "1";
  if (value !== "0" && value !== "1") throw Error("Invalid MU_GRAND_RESET_COMMAND_ENABLED");
  return Object.freeze({ enabled: value === "1" });
}
