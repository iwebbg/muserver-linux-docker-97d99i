import { monsterSpawnPosition, type Monster } from "./monsters.ts";
import { legacyCombatRandom } from "./normal-combat.ts";
/** user.cpp gObjStateSetCreate: MaxRegenTime is DWORD, initialized from the
 * signed source seconds*1000 expression. GetTickCount subtraction wraps too. */
export function monsterRespawnDelay(monster: Monster) {
  return (Math.imul(monster.attributes.regenTime, 1000) + 1000) >>> 0;
}
export function monsterRespawnDue(monster: Monster, now: number, at: number) {
  const elapsed = (Math.trunc(now) - Math.trunc(at)) >>> 0;
  return elapsed > monsterRespawnDelay(monster);
}
interface Host {
  monsters: Map<number, Monster>;
  deaths: WeakMap<Monster, number>;
  clock: () => number;
  canPlace: (map: number, x: number, y: number, fixed: boolean) => boolean;
  availableMap: (map: number) => boolean;
  removeView: (monster: Monster) => void;
  held?: (monster: Monster) => boolean;
  created: (previous: Monster, monster: Monster) => void;
}
/** Source gObjMonsterRegen. Only population-owned normal monsters enter here;
 * event monsters/NPCs/summons require their own lifecycle. Never revive in place:
 * a fresh object fences old path jobs, attacks and contribution ledgers. */
export class MonsterRespawn {
  private readonly retries = new WeakMap<Monster, number>();
  private readonly host: Host;
  private readonly random: () => number;
  constructor(host: Host, random = legacyCombatRandom) {
    this.host = host;
    this.random = random;
  }
  private roll(size: number) {
    const raw = this.random();
    if (!Number.isInteger(raw) || raw < 0 || raw > 32767) throw Error("Invalid respawn random source");
    return raw % size;
  }
  tick() {
    const h = this.host,
      now = h.clock();
    for (const monster of h.monsters.values()) {
      const diedAt = h.deaths.get(monster);
      if (
        monster.life > 0 ||
        diedAt === undefined ||
        h.held?.(monster) ||
        !monsterRespawnDue(monster, now, this.retries.get(monster) ?? diedAt)
      )
        continue;
      if (
        monster.spawn.section >= 3 ||
        monster.map === 9 ||
        monster.map >= 11 ||
        monster.definition >= 200 ||
        [44, 53, 54, 55, 56, 76, 78, 79, 80, 81, 82, 83].includes(monster.definition) ||
        monster.attributes.attribute === 100
      )
        continue;
      // Destroy the old corpse before even trying placement; failure restarts
      // the full delay without resurrecting or reannouncing that corpse.
      h.removeView(monster);
      let map = monster.map,
        position: { x: number; y: number } | null = null;
      if (monster.definition === 43) {
        map = [0, 2, 3][this.roll(3)]!;
        if (h.availableMap(map))
          for (let i = 0; i < 100; i++) {
            const x = 10 + this.roll(230),
              y = 10 + this.roll(230);
            if (h.canPlace(map, x, y, false)) {
              position = { x, y };
              break;
            }
          }
      } else if (h.availableMap(map))
        position = monsterSpawnPosition(monster.spawn, map, h.canPlace, (size) => this.roll(size));
      if (!position) {
        this.retries.set(monster, now);
        continue;
      }
      const next = { ...monster, ...position, map, life: monster.maxLife };
      h.monsters.set(monster.id, next);
      h.deaths.delete(monster);
      this.retries.delete(monster);
      h.created(monster, next);
    }
  }
}
