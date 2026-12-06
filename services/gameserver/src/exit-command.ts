/** DTData/Commands.ini [ExitCommand], from MU_EXIT_COMMAND_*. Type 0 waits 5 seconds, type 1 disconnects at once. */
export interface ExitSettings {
  readonly enabled: boolean;
  readonly force: boolean;
  readonly onlyForVips: boolean;
  readonly delayMs: number;
}
export function readExitSettings(env: NodeJS.ProcessEnv = {}): ExitSettings {
  const flag = (suffix: string, fallback: string) => {
    const name = `MU_EXIT_COMMAND_${suffix}`,
      value = env[name] ?? fallback;
    if (value !== "0" && value !== "1") throw Error(`Invalid ${name}`);
    return value === "1";
  };
  return Object.freeze({
    enabled: flag("ENABLED", "1"),
    force: flag("TYPE", "0"),
    onlyForVips: flag("ONLY_FOR_VIPS", "0"),
    delayMs: 5000,
  });
}
