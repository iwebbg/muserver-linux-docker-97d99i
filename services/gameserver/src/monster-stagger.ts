/** UserAttack gObjAttack rolls the physical monster reaction after armor wear.
 * It queues state message4 only when damage>=5 and raw rand()%26==0. */
export function monsterStaggerRoll(damage: number, random: () => number) {
  if (!Number.isInteger(damage) || damage < 0 || damage > 2147483647) throw Error("Invalid stagger damage");
  if (damage < 5) return false;
  const raw = random();
  if (!Number.isInteger(raw) || raw < 0 || raw > 32767) throw Error("Invalid stagger random source");
  return raw % 26 === 0;
}
export { MonsterMessages as MonsterStaggers } from "./monster-messages.ts";
