import type { Monster } from "./monsters.ts";
import { magicCancelPacket } from "./mana-shield.ts";
/** Skill 51 Ice Age hold (UserAttack m_SkillHarden/m_SkillHardenTime): the monster stops moving for 7 hits
 * or 7 seconds, whichever comes first, and cannot be held again meanwhile. View-state bit 0x20. */
export class MonsterHarden {
  private readonly held = new Map<Monster, { hits: number; until: number }>();
  private closed = false;
  active(monster: Monster) {
    return this.held.has(monster);
  }
  apply(monster: Monster, now: number) {
    if (this.closed || monster.life <= 0 || this.active(monster)) return false;
    this.held.set(monster, { hits: 7, until: now + 7000 });
    monster.viewState = (monster.viewState ?? 0) | 0x20;
    return true;
  }
  /** gObjAttack: every landed (non-miss) hit uses one of the seven holds. */
  hit(monster: Monster, cancel: (monster: Monster, packet: Buffer) => void) {
    const state = this.held.get(monster);
    if (!state) return;
    if (--state.hits <= 0) this.release(monster, cancel);
  }
  reset(previous: Monster, next: Monster) {
    this.held.delete(previous);
    next.viewState = (next.viewState ?? 0) & ~0x20;
  }
  tick(monsters: ReadonlyMap<number, Monster>, now: number, cancel: (monster: Monster, packet: Buffer) => void) {
    for (const [monster, state] of this.held) {
      if (monsters.get(monster.id) !== monster) this.held.delete(monster);
      else if (now >= state.until) this.release(monster, cancel);
    }
  }
  private release(monster: Monster, cancel: (monster: Monster, packet: Buffer) => void) {
    this.held.delete(monster);
    monster.viewState = (monster.viewState ?? 0) & ~0x20;
    cancel(monster, magicCancelPacket(51, monster.id));
  }
  close() {
    this.closed = true;
    this.held.clear();
  }
}
