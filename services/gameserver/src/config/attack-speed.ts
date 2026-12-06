export interface AttackSpeedSettings {
  readonly ignorePackets: boolean;
  readonly hackCheckCount: number;
  readonly penalty: number;
  readonly kickEnabled: boolean;
  readonly kickCount: number;
}
/** DarksTeam commonserver.cfg scalar policy, independent of computed thresholds. */
export function readAttackSpeedSettings(env: NodeJS.ProcessEnv = {}): AttackSpeedSettings {
  const integer = (name: string, fallback: number, max = 2147483647) => {
    const text = env[name] ?? String(fallback);
    if (!/^\d+$/.test(text) || !Number.isSafeInteger(Number(text)) || Number(text) > max)
      throw Error(`Invalid ${name}`);
    return Number(text);
  };
  return Object.freeze({
    ignorePackets: integer("MU_IS_IGNORE_PACKET_HACK_DETECT", 0, 1) === 1,
    hackCheckCount: integer("MU_HACK_CHECK_COUNT", 3),
    penalty: integer("MU_SPEED_HACK_PENALTY", 3),
    kickEnabled: integer("MU_IS_KICK_DETEC_HACK_COUNT_LIMIT", 0, 1) === 1,
    kickCount: integer("MU_DETECTED_HACK_KICK_COUNT", 15),
  });
}
