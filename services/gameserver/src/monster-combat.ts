import type { MonsterDefinition } from "./monsters.ts";
import { legacyCombatRandom } from "./normal-combat.ts";
/** Ordinary gObjGetAttackDamage monster branch and gObjAttack accuracy/minimum.
 * One accuracy draw, one damage draw on hit; monsters have no critical roll. */
export function resolveMonsterHit(
  monster: Pick<MonsterDefinition, "level" | "damageMin" | "damageMax" | "attackRating">,
  target: { defense: number; blocking: number },
  random: () => number = legacyCombatRandom,
) {
  // OBJECTSTRUCT::Level is signed short; the JSON/source attribute is int.
  const level = (monster.level << 16) >> 16;
  const valid = (n: number) => Number.isInteger(n) && n >= 0 && n <= 2147483647;
  if (
    ![monster.level, monster.damageMin, monster.damageMax, monster.attackRating, target.defense, target.blocking].every(
      valid,
    ) ||
    level < 1 ||
    monster.damageMin > monster.damageMax ||
    monster.attackRating < 1
  )
    throw Error("Invalid monster combat state");
  const roll = (size: number) => {
    const value = random();
    if (!valid(value) || value > 32767) throw Error("Invalid monster combat random source");
    return value % size;
  };
  const lowAccuracy = monster.attackRating < target.blocking;
  if (lowAccuracy ? roll(100) >= 3 : roll(monster.attackRating) < target.blocking)
    return Object.freeze({ damage: 0, flags: 0x20 as 0 | 0x20 });
  let damage = monster.damageMin + roll(monster.damageMax - monster.damageMin + 1) - target.defense;
  if (lowAccuracy) damage = Math.trunc(Math.imul(damage, 20) / 100);
  const floor = Math.trunc(level / 10);
  if (damage < floor) damage = Math.max(1, floor);
  return Object.freeze({ damage, flags: 0 as 0 | 0x20 });
}
/** gObjMonsterAttack's class-specific casts are never approximated by a normal
 * hit. Mixed attackType>=100 also remains gated until its magic branch exists. */
export function ordinaryMonsterAttack(monster: { definition: number; attributes: { attackType: number } }) {
  return monster.attributes.attackType === 0 && ![66, 73, 77, 89, 95, 112, 118, 124, 130].includes(monster.definition);
}
export interface ReceivedHit {
  damage: number;
  wear: number | null;
  /** Mana left after a Mana Shield absorbed part of the hit. */
  mana?: number;
}
