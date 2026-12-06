export interface VipSettings {
  readonly enabled: boolean;
  readonly minLevel: number;
  readonly zen: number;
  readonly durationDays: number;
  readonly bonusExp: number;
  readonly requiredCredits: number;
  readonly minResets: number;
  readonly minGrandResets: number;
}
/** DTData/VipSystem.ini [VipSystem] through MU_VIP_* variables. Type 1 (VIP per account, MEMB_INFO) is not
 * supported: the existing OnlyForVIPs checks read the character's own IsVip/VipExpirationTime, so MU_VIP_TYPE
 * accepts only 0 and fails closed otherwise. */
export function readVipSettings(env: NodeJS.ProcessEnv = {}): VipSettings {
  const n = (name: string, fallback: number, min: number, max: number) => {
    const value = env[name] ?? String(fallback);
    if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value)) || Number(value) < min || Number(value) > max)
      throw Error(`Invalid ${name}`);
    return Number(value);
  };
  n("MU_VIP_TYPE", 0, 0, 0);
  return Object.freeze({
    enabled: n("MU_VIP_ENABLED", 1, 0, 1) === 1,
    minLevel: n("MU_VIP_MIN_LEVEL", 50, 1, 400),
    zen: n("MU_VIP_ZEN", 50000000, 0, 2000000000),
    durationDays: n("MU_VIP_DURATION_DAYS", 7, 1, 3650),
    bonusExp: n("MU_VIP_BONUS_EXP", 100, 0, 100000),
    requiredCredits: n("MU_VIP_REQUIRED_CREDITS", 0, 0, 2147483647),
    minResets: n("MU_VIP_MIN_RESETS", 0, 0, 2147483647),
    minGrandResets: n("MU_VIP_MIN_GRAND_RESETS", 0, 0, 2147483647),
  });
}
