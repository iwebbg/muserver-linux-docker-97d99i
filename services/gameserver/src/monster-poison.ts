import type { Monster } from "./monsters.ts";
import type { Actor } from "./world.ts";
/** UserMagic gObjSkillBeAttackProc: both float operations round to binary32.
 * Small positive life can lose zero; poison cannot kill a live ordinary target. */
export function poisonVitals(life: number) {
  if (!Number.isFinite(life) || life < 0 || life > 2147483648) throw Error("Invalid poison life");
  const current = Math.fround(life),
    damage = current > 0 ? Math.max(0, Math.trunc(Math.fround(Math.fround(current * 3) / 100))) : 1;
  return { life: Math.max(0, Math.fround(current - damage)), damage };
}
export function poisonCancelPacket(target: number) {
  if (!Number.isInteger(target) || target < 0 || target > 5599) throw Error("Invalid poison target");
  return Buffer.from([0xc1, 6, 0x1b, 1, target >>> 8, target & 255]);
}
/** Prepared owner-only poison lifecycle. Source lpAttackObj is shared with Ice:
 * a newly admitted cold effect replaces poison's attribution, not its counter. */
export class MonsterPoison {
  private readonly states = new Map<Monster, { count: number; attacker: Actor }>();
  private at: number;
  private closed = false;
  constructor(now: number) {
    this.at = now;
  }
  active(monster: Monster) {
    return this.states.has(monster);
  }
  apply(monster: Monster, attacker: Actor) {
    if (this.closed || monster.life <= 0 || this.active(monster)) return false;
    this.states.set(monster, { count: 20, attacker });
    monster.viewState = (monster.viewState ?? 0) | 1;
    return true;
  }
  attribute(monster: Monster, attacker: Actor) {
    const state = this.states.get(monster);
    if (state) state.attacker = attacker;
  }
  reset(previous: Monster, next: Monster) {
    this.states.delete(previous);
    next.viewState = (next.viewState ?? 0) & 0xfe;
  }
  tick(
    monsters: ReadonlyMap<number, Monster>,
    now: number,
    hit: (monster: Monster, attacker: Actor, damage: number) => void,
    cancel: (monster: Monster, packet: Buffer) => void,
  ): ReadonlySet<Monster> {
    const blocked = new Set<Monster>();
    if (this.closed) return blocked;
    for (const monster of this.states.keys()) if (monsters.get(monster.id) !== monster) this.states.delete(monster);
    if ((Math.trunc(now) - Math.trunc(this.at)) >>> 0 < 1000) return blocked;
    this.at = now;
    for (const [monster, state] of this.states) {
      blocked.add(monster); // Source else-if skips cold even on poison's final call.
      state.count--;
      if (state.count % 3 !== 0) continue;
      const alive = monster.life > 0,
        next = poisonVitals(monster.life);
      monster.life = next.life;
      // Corpse ledgers/awards have already settled; never recreate them.
      if (alive && next.damage > 0) hit(monster, state.attacker, next.damage);
      if (state.count === 0) {
        this.states.delete(monster);
        monster.viewState = (monster.viewState ?? 0) & 0xfe;
        cancel(monster, poisonCancelPacket(monster.id));
      }
    }
    return blocked;
  }
  close() {
    this.closed = true;
    this.states.clear();
  }
}
