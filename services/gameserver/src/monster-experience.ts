import type { Actor } from "./world.ts";
import type { Monster } from "./monsters.ts";
import { legacyCombatRandom } from "./normal-combat.ts";
import { DEFAULT_PARTY_EXPERIENCE } from "./config/gameplay.ts";
/** The Linux entry/progression curve extends the source's initialized1..349 table to400. Its SIGNED
 * cap may be negative; never turn that into a grant. */
export function experienceCap(level: number) {
  const over = level - 255;
  return ((9 + level) * level * level * 10 + (level > 255 ? (9 + over) * over * over * 1000 : 0)) | 0;
}
/** UserParty.cpp gObjExpParty for the members within 10 tiles of the monster on its map (the caller
 * filters them). Returns the monster's money (the shared total scaled by the rate) and each member's
 * experience in input order. Corrections: an empty party yields nothing instead of dividing by zero. */
export function partyExperience(
  members: readonly { level: number; heroClass: number; map: number }[],
  killerLevel: number,
  monsterLevel: number,
  rate: number,
  random = legacyCombatRandom,
  percents: { readonly plain: readonly number[]; readonly set: readonly number[] } = DEFAULT_PARTY_EXPERIENCE,
  /** Per-member experience rates (VIP bonus); the monster's money always uses `rate`. */
  memberRates?: readonly number[],
) {
  const n = members.length;
  if (
    n < 1 ||
    n > 5 ||
    ![killerLevel, monsterLevel, rate].every(Number.isInteger) ||
    monsterLevel < 0 ||
    monsterLevel > 65535 ||
    rate < 0 ||
    rate > 100000 ||
    members.some((m) => !Number.isInteger(m.level) || m.level < 1 || m.level > 400 || !Number.isInteger(m.heroClass))
  )
    throw Error("Unsupported party experience state");
  const totalLevel = members.reduce((sum, m) => sum + m.level, 0),
    classes = new Set(members.map((m) => m.heroClass >> 4)),
    set = classes.has(0) && classes.has(1) && classes.has(2);
  let percent = 100;
  if (n > 1) percent = (set ? percents.set : percents.plain)[n - 2]!;
  const partyLevel = n > 1 ? Math.trunc(totalLevel / n) : totalLevel;
  let level = Math.trunc(Math.imul(monsterLevel + 10, monsterLevel) / 4);
  if (monsterLevel + 10 < partyLevel) level = Math.trunc(Math.imul(level, monsterLevel + 10) / partyLevel);
  if (monsterLevel >= 65)
    level =
      n === 1
        ? (level + Math.imul(monsterLevel - 64, Math.trunc(monsterLevel / 4))) | 0
        : Math.trunc(level + (200 - killerLevel * 0.2));
  let total = 0;
  if (level > 0) {
    const maximum = Math.trunc(level / 2);
    total = level;
    if (maximum >= 1) {
      const raw = random();
      if (!Number.isInteger(raw) || raw < 0 || raw > 32767) throw Error("Invalid experience random source");
      total = (total + (raw % maximum)) | 0;
    }
  }
  const scale = (value: number, by = rate) => {
    const scaled = Math.fround(Math.fround(value) * Math.fround(by));
    return scaled > 0 && scaled < 2147483648 ? Math.trunc(scaled) : 0;
  };
  if (memberRates && (memberRates.length !== n || memberRates.some((r) => !Number.isInteger(r) || r < 0 || r > 100000)))
    throw Error("Unsupported party experience state");
  const experiences = members.map((m, i) => {
    let exp = Math.trunc(Math.trunc(Math.imul(Math.imul(total, percent), m.level) / totalLevel) / 100);
    if (m.map >= 11 && m.map <= 16) exp = Math.trunc(Math.imul(exp, 60) / 100);
    return scale(Math.min(exp, experienceCap(m.level)), memberRates?.[i] ?? rate);
  });
  return { money: scale(total), experiences };
}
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
  /** The VIP bonus: the hero's own experience uses rate + bonusRate (capped at 100000); {@link monsterBaseExperience}
   * gives the unbonused value the monster's money is built from. */
  bonusRate = 0,
) {
  return monsterExperienceOf(heroLevel, monsterLevel, map, damage, maxLife, rate, random, bonusRate).experience;
}
/** monsterExperience plus the value at the plain rate (for the dropped money). One random draw, as the source. */
export function monsterExperienceOf(
  heroLevel: number,
  monsterLevel: number,
  map: number,
  damage: number,
  maxLife: number,
  rate: number,
  random = legacyCombatRandom,
  bonusRate = 0,
) {
  if (
    ![heroLevel, monsterLevel, map, damage, maxLife, rate, bonusRate].every(Number.isInteger) ||
    bonusRate < 0 ||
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
  const cap = experienceCap(heroLevel),
    value = Math.min(experience, cap);
  // Source float->int overflow has no portable C++ result. Refuse an award
  // outside positive signed32 rather than silently minting a wrapped reward.
  const scale = (by: number) => {
    const scaled = Math.fround(Math.fround(value) * Math.fround(by));
    return scaled > 0 && scaled < 2147483648 ? Math.trunc(scaled) : 0;
  };
  return { experience: scale(Math.min(100000, rate + bonusRate)), base: scale(rate) };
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
