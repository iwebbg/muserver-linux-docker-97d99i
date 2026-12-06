import type { Actor } from "./world.ts";
export type MonsterMessage =
  | { readonly code: 0; readonly attacker: Actor; readonly at: number }
  | { readonly code: 4; readonly at: number }
  | { readonly code: 2; readonly attacker: Actor; readonly at: number }
  | { readonly code: 1; readonly attacker: Actor; readonly at: number };
/** Source MAXMESSAGE10, shared0/4/1/2 slots. At capacity the first replaceable2
 * slot is overwritten WITHOUT the requested delay, as gObjAddMsgSendDelay does.
 * Future6/7 handlers must join the same replacement policy. */
export class MonsterMessages {
  private readonly messages = new WeakMap<object, (MonsterMessage | undefined)[]>();
  private put(monster: object, message: MonsterMessage, now: number) {
    let rows = this.messages.get(monster);
    if (!rows) {
      rows = Array(10).fill(undefined);
      this.messages.set(monster, rows);
    }
    let slot = rows.indexOf(undefined);
    if (slot < 0) {
      slot = rows.findIndex((row) => row?.code === 2);
      if (slot < 0) return false;
      message = { ...message, at: Math.trunc(now) >>> 0 };
    }
    rows[slot] = message;
    return true;
  }
  add(monster: object, now: number) {
    return this.put(monster, { code: 4, at: (Math.trunc(now) + 100) >>> 0 }, now);
  }
  attacked(monster: object, attacker: Actor, now: number) {
    return this.put(monster, { code: 0, attacker, at: (Math.trunc(now) + 100) >>> 0 }, now);
  }
  died(monster: object, attacker: Actor, now: number) {
    return this.put(monster, { code: 1, attacker, at: (Math.trunc(now) + 800) >>> 0 }, now);
  }
  knockback(monster: object, attacker: Actor, now: number) {
    return this.put(monster, { code: 2, attacker, at: (Math.trunc(now) + 150) >>> 0 }, now);
  }
  drain(monster: object, now: number, apply: (message: MonsterMessage) => void) {
    const rows = this.messages.get(monster);
    if (!rows) return;
    for (let i = 0; i < rows.length; i++) {
      const message = rows[i];
      if (message && Math.trunc(now) >>> 0 > message.at) {
        apply(message);
        rows[i] = undefined;
      }
    }
  }
}
