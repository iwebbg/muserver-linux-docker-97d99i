/** DTData/Commands.ini sections that share Enable/MinLevel/Price/OnlyForGM (+ MinResets/RequiredCredits): the
 * values come from .env as MU_<PREFIX>_ENABLED, _MIN_LEVEL, _PRICE, _ONLY_FOR_GM, _MIN_RESETS, _REQUIRED_CREDITS. */
export interface FixedCommandSettings {
  readonly enabled: boolean;
  readonly minLevel: number;
  readonly price: number;
  readonly onlyForGm: boolean;
  readonly onlyForVips: boolean;
  readonly minResets: number;
  readonly requiredCredits: number;
}
export function readFixedCommand(
  env: NodeJS.ProcessEnv,
  prefix: string,
  defaults: { minLevel: number; price: number; minResets?: number; requiredCredits?: number },
): FixedCommandSettings {
  const integer = (suffix: string, fallback: number, minimum: number, maximum: number) => {
    const name = `${prefix}_${suffix}`,
      value = env[name] ?? String(fallback);
    if (!/^\d+$/.test(value) || !(Number(value) >= minimum && Number(value) <= maximum)) throw Error(`Invalid ${name}`);
    return Number(value);
  };
  const flag = (suffix: string, fallback: number) => integer(suffix, fallback, 0, 1) === 1;
  return Object.freeze({
    enabled: flag("ENABLED", 1),
    minLevel: integer("MIN_LEVEL", defaults.minLevel, 1, 400),
    price: integer("PRICE", defaults.price, 0, 2000000000),
    onlyForGm: flag("ONLY_FOR_GM", 0),
    onlyForVips: flag("ONLY_FOR_VIPS", 0),
    minResets: integer("MIN_RESETS", defaults.minResets ?? 0, 0, 2147483647),
    requiredCredits: integer("REQUIRED_CREDITS", defaults.requiredCredits ?? 0, 0, 2147483647),
  });
}
/** A bare command (no arguments): "/online" is the command, "/online x" a usage error. */
export function bareCommand(text: string, syntax: string): "run" | "usage" | "unsupported" {
  return text === syntax ? "run" : text.startsWith(syntax + " ") ? "usage" : "unsupported";
}
/** A command with free text after the syntax: returns the trimmed text ("" = usage). */
export function textCommand(text: string, syntax: string): { text: string } | null {
  if (text !== syntax && !text.startsWith(syntax + " ")) return null;
  return { text: text.slice(syntax.length).trim() };
}
/** A plain 0/1 Enable switch (BanPostCommand, UnBanPostCommand). */
export function readEnableFlag(env: NodeJS.ProcessEnv, name: string) {
  const value = env[name] ?? "1";
  if (value !== "0" && value !== "1") throw Error(`Invalid ${name}`);
  return value === "1";
}
