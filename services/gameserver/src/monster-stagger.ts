/** UserAttack gObjAttack rolls the physical monster reaction after armor wear.
 * It queues state message4 only when damage>=5 and raw rand()%26==0. */
export function monsterStaggerRoll(damage: number, random: () => number) {
  if (!Number.isInteger(damage) || damage < 0 || damage > 2147483647) throw Error("Invalid stagger damage");
  if (damage < 5) return false;
  const raw = random();
  if (!Number.isInteger(raw) || raw < 0 || raw > 32767) throw Error("Invalid stagger random source");
  return raw % 26 === 0;
}
/** user.h MAXMESSAGE10; gObjAddMsgSendDelay finds the first unused entry.
 * A full queue of message4 has no replaceable2/6/7 entry and drops the new one.
 * gObjMsgProc compares DWORD now>deadline literally, including source wrap. */
export class MonsterStaggers {
  private readonly messages = new WeakMap<object, (number | undefined)[]>();
  add(monster: object, now: number) {
    let rows = this.messages.get(monster);
    if (!rows) {
      rows = Array(10).fill(undefined);
      this.messages.set(monster, rows);
    }
    const slot = rows.indexOf(undefined);
    if (slot < 0) return false;
    rows[slot] = (Math.trunc(now) + 100) >>> 0;
    return true;
  }
  drain(monster: object, now: number, apply: () => void) {
    const rows = this.messages.get(monster);
    if (!rows) return;
    for (let i = 0; i < rows.length; i++)
      if (rows[i] !== undefined && Math.trunc(now) >>> 0 > rows[i]!) {
        apply();
        rows[i] = undefined;
      }
  }
}
