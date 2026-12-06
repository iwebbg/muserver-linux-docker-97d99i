import type { CombatProfile } from "./combat-profile.ts";
import { legacyCombatRandom, type NormalHit } from "./normal-combat.ts";
import type { SkillDefinition } from "./skills/definitions.ts";
/** Knight/Magic Gladiator sword skills: AT_SKILL_SWORD1..5 use the normal physical damage. */
export const physicalSpells: ReadonlySet<number> = new Set([19, 20, 21, 22, 23]);
/** gObjAttack SWORD1..5: after the normal damage and its minimum, damage*(200+energy/div)/100
 * with div 10 (30 for Magic Gladiators), in int32 arithmetic. */
export function swordSkillDamage(damage: number, energy: number, heroClass: number) {
  if (damage <= 0) return damage;
  return Math.trunc(Math.imul(damage, 200 + Math.trunc(energy / (heroClass >> 4 === 3 ? 30 : 10))) / 100);
}
/** Melee skills the source routes through the 1E cast and 1D hit protocol (ProtocolAttack allowlist).
 * Each target takes one normal hit (gObjGetAttackDamage) scaled by skillDamage(). */
export const meleeDurationSpells: ReadonlySet<number> = new Set([41, 42, 43, 47, 52, 55]);
/** gObjAttack per-skill multiplier in percent, applied after the normal hit and its minimum; the
 * skill-specific energy divisor is 10 (30 for Magic Gladiators) unless the source says otherwise. */
export function skillMultiplier(skill: number, energy: number, heroClass: number, helper = -1): number | null {
  const div = heroClass >> 4 === 3 ? 30 : 10;
  switch (skill) {
    case 19:
    case 20:
    case 21:
    case 22:
    case 23:
    case 41:
      return 200 + Math.trunc(energy / div);
    case 42:
      return 240 + Math.trunc(energy / 10);
    case 43:
      return 230 + Math.trunc(energy / 10);
    case 55:
      return 230 + Math.trunc(energy / 30);
    case 49:
      return 230 + Math.trunc(energy / div);
    case 51:
      return 200;
    case 47:
      // Mounted strike: Dinorant (13,3) 225, Uniria (13,2) 210, otherwise the plain hit.
      return helper === 13 * 32 + 3
        ? 225 + Math.trunc(energy / div)
        : helper === 13 * 32 + 2
          ? 210 + Math.trunc(energy / div)
          : 100;
    case 52:
      return 250;
    default:
      return null;
  }
}
export function skillDamage(skill: number, damage: number, energy: number, heroClass: number, helper = -1) {
  const percent = skillMultiplier(skill, energy, heroClass, helper);
  if (percent === null) throw Error("Skill has no damage multiplier");
  return damage <= 0 ? damage : Math.trunc(Math.imul(damage, percent) / 100);
}
export const targetedSpells: ReadonlySet<number> = new Set([
  1, 2, 3, 4, 7, 11, 16, 17, 26, 27, 28, 18, 19, 20, 21, 22, 23, 49, 51,
]);
/** Directional skills implemented through the 1E cast and 1D hit protocol. */
export const durationSpells: ReadonlySet<number> = new Set([5, 8, 9, 10, 12, 13, 14, 24, ...meleeDurationSpells]);
/** CObjUseSkill::UseSkill(x,y,dir) notice, encrypted by the socket owner. */
export function durationCastPacket(skill: number, caster: number, x: number, y: number, direction: number) {
  if (
    !durationSpells.has(skill) ||
    !Number.isInteger(caster) ||
    caster < 0 ||
    caster > 5599 ||
    ![x, y, direction].every((n) => Number.isInteger(n) && n >= 0 && n <= 255)
  )
    throw Error("Invalid duration cast");
  return Buffer.from([0xc1, 9, 0x1e, skill, caster >>> 8, caster & 255, x, y, direction]);
}
/** The original client sends six decoded bytes in C3/19. Dis from the old
 * seven-byte struct is not sent by its independently audited targeted sender. */
export function spellAttack(packet: Buffer, wireType: number) {
  if (
    wireType !== 0xc3 ||
    packet.length !== 6 ||
    packet[0] !== 0xc1 ||
    packet[1] !== 6 ||
    packet[2] !== 0x19 ||
    !targetedSpells.has(packet[3]!)
  )
    throw Error("Unsupported targeted spell packet");
  const target = packet.readUInt16BE(4);
  if (target > 5599) throw Error("Invalid spell target");
  return Object.freeze({ skill: packet[3]!, target });
}
/** Skill 18 Defense (AT_SKILL_BLOCKING): a shield worn on the left with the skill bit halves
 * incoming hits for 4 seconds. GCActionSend broadcasts action 18 to the viewport only. */
export function blockingPacket(actor: number, direction: number) {
  if (
    !Number.isInteger(actor) ||
    actor < 0 ||
    actor > 5599 ||
    !Number.isInteger(direction) ||
    direction < 0 ||
    direction > 7
  )
    throw Error("Invalid blocking action");
  return Buffer.from([0xc1, 7, 0x18, actor >>> 8, actor & 255, direction, 18]);
}
/** ProtocolAttack GCMagicAttackNumberSend, encrypted by the socket owner. */
export function spellAnimationPacket(skill: number, caster: number, target: number, success = true) {
  if (
    !(targetedSpells.has(skill) || skill === 55) ||
    ![caster, target].every((id) => Number.isInteger(id) && id >= 0 && id <= 5599) ||
    typeof success !== "boolean"
  )
    throw Error("Invalid spell animation");
  return Buffer.from([
    0xc1,
    8,
    0x19,
    skill,
    caster >>> 8,
    caster & 255,
    (target >>> 8) | (success ? 128 : 0),
    target & 255,
  ]);
}
/** Ordinary Wizard/MG targeted damage: source uses normal defense for damage,
 * and only the right staff increases the spell range. Skill/effect bonuses and
 * excellent worn equipment are not admitted by the current combat profile. */
export function resolveSpellHit(
  profile: CombatProfile,
  level: number,
  skill: Pick<SkillDefinition, "damage">,
  target: { defense: number; blocking: number },
  random = legacyCombatRandom,
): NormalHit {
  const integer = (n: number, max = 2147483647) => Number.isInteger(n) && n >= 0 && n <= max,
    checked = (n: number) => {
      if (!integer(n)) throw Error("Unsupported magic damage range");
      return n;
    };
  if (
    !integer(level, 400) ||
    level < 1 ||
    !integer(profile.attackRate) ||
    profile.attackRate < 1 ||
    !integer(profile.criticalPercent) ||
    ![profile.magicMin, profile.magicMax, skill.damage, target.defense, target.blocking].every((n) => integer(n)) ||
    profile.magicMin > profile.magicMax
  )
    throw Error("Invalid magic combat state");
  let min = checked(skill.damage + profile.magicMin),
    max = checked(skill.damage + Math.trunc(skill.damage / 2) + profile.magicMax);
  const staff = profile.items[0];
  if (staff && staff.definition >= 160 && staff.definition < 192) {
    if (![0, Math.fround(0.2), Math.fround(0.3), 0.5, 1].includes(staff.durabilityLoss))
      throw Error("Invalid staff durability state");
    let bonus = Math.trunc(staff.magic / 2) + staff.level * 2;
    bonus -= Math.trunc(Math.fround(bonus * staff.durabilityLoss)) & 65535;
    min = checked(min + Math.trunc(checked(min * bonus) / 100));
    max = checked(max + Math.trunc(checked(max * bonus) / 100));
  }
  if (max < min || max - min + 1 > 2147483647) throw Error("Unsupported magic damage range");
  const roll = (size: number) => {
      const n = random();
      if (!integer(n, 32767)) throw Error("Invalid magic random source");
      return n % size;
    },
    low = profile.attackRate < target.blocking;
  if (low ? roll(100) >= 3 : roll(profile.attackRate) < target.blocking)
    return Object.freeze({ damage: 0, flags: 0x20, wearWeapon: false });
  roll(1); // Literal CMagicInf::GetDamage rand()%(+1), result overwritten below.
  let damage = min + roll(max - min + 1) - target.defense;
  const critical = profile.criticalPercent > 0 && roll(100) < profile.criticalPercent;
  if (critical) damage = max - target.defense;
  const wearWeapon = damage > 0;
  if (low) damage = Math.trunc(Math.imul(damage, 20) / 100);
  const floor = Math.trunc(level / 10);
  if (damage < floor) damage = Math.max(1, floor);
  return Object.freeze({ damage, flags: critical ? 0x80 : 0, wearWeapon });
}

/** UserAttack::retResistance for thunder/cold: zero consumes no RNG.
 * Resistance suppresses the status effect and the animation success bit, not damage. */
export function resistanceEffect(resistance: number, random = legacyCombatRandom): boolean {
  if (!Number.isInteger(resistance) || resistance < 0 || resistance > 255) throw Error("Invalid spell resistance");
  if (resistance === 0) return true;
  const value = random();
  if (!Number.isInteger(value) || value < 0 || value > 32767) throw Error("Invalid resistance random source");
  return value % (resistance + 1) === 0;
}

/** AT_SKILL_SLOW: already-cold targets skip resistance RNG entirely. */
export function coldEffect(resistance: number, active: boolean, random = legacyCombatRandom): boolean {
  if (typeof active !== "boolean") throw Error("Invalid cold state");
  return !active && resistanceEffect(resistance, random);
}

/** AT_SKILL_POISON: an existing poison counter skips resistance RNG entirely. */
export function poisonEffect(resistance: number, active: boolean, random = legacyCombatRandom): boolean {
  if (typeof active !== "boolean") throw Error("Invalid poison state");
  return !active && resistanceEffect(resistance, random);
}
