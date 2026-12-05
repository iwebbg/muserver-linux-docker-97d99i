import type { Actor } from "./world.ts";
export type MonsterMessage =
  | { readonly code: 0; readonly attacker: Actor; readonly at: number }
  | { readonly code: 4; readonly at: number }
  | { readonly code: 1; readonly attacker: Actor; readonly at: number };
/** Source MAXMESSAGE10, shared first-free slots for attacked0, stagger4 and death1.
 * Active codes are not replaceable2/6/7. DWORD literal now>deadline remains. */
export class MonsterMessages {
  private readonly messages = new WeakMap<object, (MonsterMessage | undefined)[]>();
  private put(monster: object, message: MonsterMessage) {
    let rows = this.messages.get(monster);
    if (!rows) {
      rows = Array(10).fill(undefined);
      this.messages.set(monster, rows);
    }
    const slot = rows.indexOf(undefined);
    if (slot < 0) return false;
    rows[slot] = message;
    return true;
  }
  add(monster: object, now: number) {
    return this.put(monster, { code: 4, at: (Math.trunc(now) + 100) >>> 0 });
  }
  attacked(monster: object, attacker: Actor, now: number) {
    return this.put(monster, { code: 0, attacker, at: (Math.trunc(now) + 100) >>> 0 });
  }
  died(monster: object, attacker: Actor, now: number) {
    return this.put(monster, { code: 1, attacker, at: (Math.trunc(now) + 800) >>> 0 });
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
