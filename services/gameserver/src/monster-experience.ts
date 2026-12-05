import type { Actor } from "./world.ts";
import type { Monster } from "./monsters.ts";
import { legacyCombatRandom } from "./normal-combat.ts";
/** UserCalc.cpp gObjMonsterExpSingle. Keep every signed32 multiplication,
 * integer division and float32 conversion in source order. Map9 is event-owned. */
export function monsterExperience(
  heroLevel: number,
  monsterLevel: number,
  map: number,
  damage: number,
  maxLife: number,
  rate: number,
  random = legacyCombatRandom,
) {
  if (
    ![heroLevel, monsterLevel, map, damage, maxLife, rate].every(Number.isInteger) ||
    heroLevel < 1 ||
    heroLevel > 400 ||
    monsterLevel < 0 ||
    monsterLevel > 65535 ||
    map < 0 ||
    map > 16 ||
    map === 9 ||
    damage < 0 ||
    damage > 2147483647 ||
    maxLife < 1 ||
    maxLife > 2147483647 ||
    rate < 0 ||
    rate > 100000
  )
    throw Error("Unsupported monster experience state");
  let level = Math.trunc(Math.imul(monsterLevel + 10, monsterLevel) / 4);
  if (monsterLevel + 10 < heroLevel) level = Math.trunc(Math.imul(level, monsterLevel + 10) / heroLevel);
  if (monsterLevel >= 65) level = (level + Math.imul(monsterLevel - 64, Math.trunc(monsterLevel / 4))) | 0;
  level = Math.max(0, level);
  const maximum = Math.trunc(level / 2);
  let experience = level;
  if (maximum >= 1) {
    const raw = random();
    if (!Number.isInteger(raw) || raw < 0 || raw > 32767) throw Error("Invalid experience random source");
    experience = (experience + (raw % maximum)) | 0;
  }
  experience = Math.trunc(Math.imul(damage, experience) / maxLife);
  if (map >= 11) experience = Math.trunc(Math.imul(experience, 60) / 100);
  const over = heroLevel - 255;
  // The Linux entry/progression curve extends the source's initialized1..349
  // table to400. Its SIGNED cap may be negative; never turn that into a grant.
  const cap =
    ((9 + heroLevel) * heroLevel * heroLevel * 10 + (heroLevel > 255 ? (9 + over) * over * over * 1000 : 0)) | 0;
  experience = Math.fround(Math.fround(Math.min(experience, cap)) * Math.fround(rate));
  // Source float->int overflow has no portable C++ result. Refuse an award
  // outside positive signed32 rather than silently minting a wrapped reward.
  return experience > 0 && experience < 2147483648 ? Math.trunc(experience) : 0;
}
type Hit = { actor: Actor; damage: number; at: number };
/** gObjMonsterSetHitDamage/UserDel:40 stable rows, individual max-life caps,
 * >20s expiry and inclusive20-tile square. Identity includes selected epoch. */
export class MonsterContributions {
  private readonly rows: (Hit | undefined)[] = Array(40);
  private readonly monster: Monster;
  private readonly current: (actor: Actor) => boolean;
  constructor(monster: Monster, current: (actor: Actor) => boolean) {
    this.monster = monster;
    this.current = current;
  }
  private prune(now: number) {
    let last = -1;
    this.rows.forEach((row, i) => {
      if (
        row &&
        (!this.current(row.actor) ||
          now - row.at > 20000 ||
          row.actor.hero.MapNumber !== this.monster.map ||
          Math.abs(row.actor.hero.MapPosX - this.monster.x) > 20 ||
          Math.abs(row.actor.hero.MapPosY - this.monster.y) > 20)
      ) {
        this.rows[i] = undefined;
        last = i;
      }
    });
    return last;
  }
  hit(actor: Actor, damage: number, now: number) {
    if (damage <= 0) return;
    const existing = this.rows.find((row) => row?.actor === actor);
    if (existing) {
      existing.damage = Math.min(this.monster.maxLife, existing.damage + damage);
      existing.at = now;
      return;
    }
    let slot = this.rows.findIndex((row) => row === undefined);
    if (slot < 0) slot = this.prune(now);
    if (slot >= 0) this.rows[slot] = { actor, damage: Math.min(this.monster.maxLife, damage), at: now };
  }
  eligible(now: number) {
    this.prune(now);
    return this.rows.filter((row): row is Hit => row !== undefined).map((row) => ({ ...row }));
  }
}

/** UserCalc gObjMonsterExpDivision adds positive return values to signed32 Money. */
export function monsterDropMoney(experiences: readonly number[]) {
  if (
    experiences.length > 40 ||
    experiences.some((exp) => !Number.isInteger(exp) || exp < -2147483648 || exp > 2147483647)
  )
    throw Error("Invalid monster money inputs");
  let money = 0;
  for (const experience of experiences) if (experience > 0) money = (money + experience) | 0;
  return money;
}
