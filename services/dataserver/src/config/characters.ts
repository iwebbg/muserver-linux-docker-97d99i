export interface CharacterSettings {
  readonly startingLevelUpPoints: number;
  readonly startingZen: number;
  readonly pointsPerLevel: readonly number[];
}
/** DTData/Common.ini Character + PointsPerLevel. Read once before listeners start. */
export function readCharacterSettings(env: NodeJS.ProcessEnv = {}): CharacterSettings {
  const integer = (name: string, fallback: number, max: number) => {
    const text = env[name] ?? String(fallback);
    if (!/^\d+$/.test(text) || !Number.isSafeInteger(Number(text)) || Number(text) > max)
      throw Error(`Invalid ${name}`);
    return Number(text);
  };
  return Object.freeze({
    startingLevelUpPoints: integer("MU_STARTING_LEVEL_UP_POINTS", 0, 65535),
    startingZen: integer("MU_STARTING_ZEN", 0, 2000000000),
    pointsPerLevel: Object.freeze(
      ["WIZARD", "KNIGHT", "ELF", "GLADIATOR"].map((name, i) =>
        integer(`MU_${name}_POINTS_PER_LEVEL`, i === 3 ? 10 : 8, 255),
      ),
    ),
  });
}
