import type { AttackSpeedSettings } from "./config/attack-speed.ts";
export interface AttackSpeedState {
  last: number;
  sum: number;
  count: number;
  kicks: number;
  penalty: number;
}
export function initialAttackSpeedState(): AttackSpeedState {
  return { last: 0, sum: 0, count: 0, kicks: 0, penalty: 0 };
}
/** ProtocolAttack::CGAttack and CObjUseSkill::SpeedHackCheck share object state.
 * DWORD ticks/counts/sums wrap; the elapsed comparison is signed int32. Normal
 * attacks set penalty before the kick branch, spells only after it. */
export function checkAttackSpeed(
  state: AttackSpeedState,
  settings: AttackSpeedSettings,
  now: number,
  threshold: number,
  weaponInHand: boolean,
  spell: boolean,
): "allow" | "ignore" | "kick" {
  if (
    !Number.isFinite(now) ||
    now < 0 ||
    now > Number.MAX_SAFE_INTEGER ||
    !Number.isInteger(threshold) ||
    threshold < 1
  )
    throw Error("Invalid attack speed clock/threshold");
  const tick = Math.trunc(now) >>> 0,
    elapsed = (tick - state.last) | 0;
  if (elapsed < threshold && elapsed !== 0 && (spell || weaponInHand)) {
    state.count = (state.count + 1) >>> 0;
    state.sum = (state.sum + elapsed) >>> 0;
    if (state.count > settings.hackCheckCount) {
      state.kicks = (state.kicks + 1) | 0;
      if (!spell) state.penalty = settings.penalty;
      if (settings.kickEnabled && state.kicks > settings.kickCount) return "kick";
      state.penalty = settings.penalty;
    }
  } else {
    state.sum = 0;
    state.count = 0;
  }
  state.last = tick;
  if (settings.ignorePackets && state.penalty > 0) {
    state.penalty--;
    return "ignore";
  }
  return "allow";
}
