import { DEFAULT_CAL_CHARACTER, type CalCharacter } from "./cal-character.ts";
export interface CombatSettings {
  /** DTData/CalCharacter.ini divisors (config/commands/CalCharacter.json); the source constants by default. */
  readonly calc: CalCharacter;
  readonly attackSpeedTimeLimit: number;
  readonly minimumAttackSpeedTime: number;
  readonly decTimePerAttackSpeed: number;
}
/** commonserver.cfg GameServerInfo, consumed by UserCalc speed-hack threshold.
 * The live ordinary attack/spell paths consume the resulting interval. */
export function readCombatSettings(
  env: NodeJS.ProcessEnv = {},
  calc: CalCharacter = DEFAULT_CAL_CHARACTER,
): CombatSettings {
  const integer = (name: string, fallback: number) => {
    const text = env[name] ?? String(fallback);
    if (!/^\d+$/.test(text) || !Number.isSafeInteger(Number(text)) || Number(text) < 1 || Number(text) > 60000)
      throw Error(`Invalid ${name}`);
    return Number(text);
  };
  const decrement = env.MU_DEC_TIME_PER_ATTACK_SPEED ?? "5.33";
  if (!/^\d+(?:\.\d{1,4})?$/.test(decrement) || !Number.isFinite(Number(decrement)) || Number(decrement) > 1000)
    throw Error("Invalid MU_DEC_TIME_PER_ATTACK_SPEED");
  return Object.freeze({
    calc,
    attackSpeedTimeLimit: integer("MU_ATTACK_SPEED_TIME_LIMIT", 800),
    minimumAttackSpeedTime: integer("MU_MINIMUM_ATTACK_SPEED_TIME", 200),
    decTimePerAttackSpeed: Math.fround(Number(decrement)),
  });
}
