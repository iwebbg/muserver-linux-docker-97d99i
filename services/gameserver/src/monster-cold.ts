import type { Monster } from "./monsters.ts";
/** Ordinary MoveMonsterProc: DelayLevel adds300 before diagonal multiplication. */
export function monsterMoveDuration(direction: number, cold: boolean) {
  if (!Number.isInteger(direction) || direction < 0 || direction > 7 || typeof cold !== "boolean")
    throw Error("Invalid monster movement state");
  const speed = 400 + (cold ? 300 : 0);
  return direction % 2 === 0 ? Math.trunc(speed * 1.3) : speed;
}
/** ProtocolAttack GCMagicCancelSend: plain C1/1B/skill7/full targetBE. */
export function coldCancelPacket(target: number) {
  if (!Number.isInteger(target) || target < 0 || target > 5599) throw Error("Invalid cold target");
  return Buffer.from([0xc1, 6, 0x1b, 7, target >>> 8, target & 255]);
}
/** UserMagic gObjSkillBeAttackProc ordinary cold branch. The world supplies poison
 * priority for each shared pulse, including poison's final call.
 * One global second call decrements once; elapsed time never bursts ten calls. */
export class MonsterCold {
  private readonly counts = new Map<Monster, number>();
  private at: number;
  private closed = false;
  constructor(now: number) {
    this.at = now;
  }
  active(monster: Monster) {
    return this.counts.has(monster);
  }
  apply(monster: Monster) {
    if (this.closed || monster.life <= 0 || this.active(monster)) return false;
    this.counts.set(monster, 10);
    monster.viewState = (monster.viewState ?? 0) | 2;
    return true;
  }
  reset(previous: Monster, next: Monster) {
    this.counts.delete(previous);
    next.viewState = (next.viewState ?? 0) & 0xfd;
  }
  tick(
    monsters: ReadonlyMap<number, Monster>,
    now: number,
    cancel: (monster: Monster, packet: Buffer) => void,
    blocked?: ReadonlySet<Monster>,
  ) {
    if (this.closed) return;
    for (const monster of this.counts.keys()) if (monsters.get(monster.id) !== monster) this.counts.delete(monster);
    if ((Math.trunc(now) - Math.trunc(this.at)) >>> 0 < 1000) return;
    this.at = now;
    for (const [monster, count] of this.counts) {
      if (blocked?.has(monster)) continue;
      if (count > 1) this.counts.set(monster, count - 1);
      else {
        this.counts.delete(monster);
        monster.viewState = (monster.viewState ?? 0) & 0xfd;
        cancel(monster, coldCancelPacket(monster.id));
      }
    }
  }
  close() {
    this.closed = true;
    this.counts.clear();
  }
}
