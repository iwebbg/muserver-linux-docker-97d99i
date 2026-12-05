import { legacyCombatRandom } from "./normal-combat.ts";
/** Source UserPk gObjUserDie normal monster-kill selection. Empty/unsuccessful
 * slots still consume draws, repeats are allowed, and a successful worn drop
 * prevents the bag fallback. Prepared until the atomic lethal owner is wired. */
export function ordinaryDeathItem(
  pkLevel: number,
  canTouch: boolean,
  hasItem: (slot: number) => boolean,
  drop: (slot: number) => boolean,
  random: () => number = legacyCombatRandom,
) {
  if (!Number.isInteger(pkLevel) || pkLevel < 0 || pkLevel > 2147483647) throw Error("Invalid death PK state");
  const pk = (pkLevel << 24) >> 24,
    roll = (mod: number) => {
      const n = random();
      if (!Number.isInteger(n) || n < 0 || n > 32767) throw Error("Invalid death random source");
      return n % mod;
    };
  const modulus = pk === 2 ? 32 : pk === 3 ? 16 : pk === 4 ? 8 : pk === 5 ? 4 : pk >= 6 ? 2 : 64,
    attempts: number[] = [];
  // rand() precedes can-touch even when the latter suppresses every attempt.
  if (roll(modulus) !== 0 || !canTouch) return Object.freeze({ slot: null, attempts: Object.freeze(attempts) });
  if (pk >= 4)
    for (let i = 0; i < 24; i++) {
      const slot = roll(12);
      if (hasItem(slot)) {
        attempts.push(slot);
        if (drop(slot)) return Object.freeze({ slot, attempts: Object.freeze(attempts) });
      }
    }
  for (let i = 0; i < 64; i++) {
    const slot = 12 + roll(64);
    if (hasItem(slot)) {
      attempts.push(slot);
      if (drop(slot)) return Object.freeze({ slot, attempts: Object.freeze(attempts) });
    }
  }
  return Object.freeze({ slot: null, attempts: Object.freeze(attempts) });
}
