import type { CombatProfile } from "./combat-profile.ts";
export interface NormalHit {
  readonly damage: number;
  readonly flags: 0 | 0x20 | 0x80;
  readonly wearWeapon: boolean;
}
/** MSVCRT rand has15 bits. Keep modulo draws and their source order explicit;
 * callers inject raw0..32767 draws for deterministic world simulations/tests. */
export const legacyCombatRandom = () => Math.floor(Math.random() * 32768);
export function resolveNormalHit(
  profile: CombatProfile,
  level: number,
  target: { readonly defense: number; readonly blocking: number },
  random: () => number = legacyCombatRandom,
  /** Elf Attack buff: gObjGetAttackDamage adds m_SkillAttack after subtracting defense. */
  bonus = 0,
): NormalHit {
  const valid = (n: number, max = 2147483647) => Number.isInteger(n) && n >= 0 && n <= max;
  if (
    !valid(level, 400) ||
    level < 1 ||
    !valid(target.defense) ||
    !valid(target.blocking) ||
    !valid(bonus) ||
    !valid(profile.attackRate) ||
    profile.attackRate < 1 ||
    !valid(profile.criticalPercent) ||
    [profile.rightMin, profile.rightMax, profile.leftMin, profile.leftMax].some((n) => !valid(n)) ||
    profile.rightMin > profile.rightMax ||
    profile.leftMin > profile.leftMax ||
    !["left", "right", "both"].includes(profile.attackHand)
  )
    throw Error("Invalid normal combat state");
  const roll = (size: number) => {
    const value = random();
    if (!valid(value, 32767)) throw Error("Invalid combat random source");
    return value % size;
  };
  const lowAccuracy = profile.attackRate < target.blocking;
  if (lowAccuracy ? roll(100) >= 3 : roll(profile.attackRate) < target.blocking)
    return Object.freeze({ damage: 0, flags: 0x20, wearWeapon: false });
  const critical = profile.criticalPercent > 0 && roll(100) < profile.criticalPercent;
  // Source rolls both hands before replacing them by their maxima on critical.
  let right = profile.rightMin + roll(profile.rightMax - profile.rightMin + 1),
    left = profile.leftMin + roll(profile.leftMax - profile.leftMin + 1);
  if (critical) {
    right = profile.rightMax;
    left = profile.leftMax;
  }
  let damage =
    (profile.attackHand === "both" ? right + left : profile.attackHand === "right" ? right : left) -
    target.defense +
    bonus;
  const wearWeapon = damage > 0;
  if (lowAccuracy) damage = Math.trunc((damage * 20) / 100);
  const floor = Math.trunc(level / 10);
  // Literal source condition: level<10 and damage===0 stays0, not1.
  if (damage < floor) damage = Math.max(1, floor);
  return Object.freeze({ damage, flags: critical ? 0x80 : 0, wearWeapon });
}
function actorId(id: number) {
  if (!Number.isInteger(id) || id < 0 || id > 5599) throw Error("Invalid combat actor ID");
}
function integer(value: number, max: number) {
  if (!Number.isInteger(value) || value < 0 || value > max) throw Error("Invalid combat packet value");
}
/** Received after framing/rolling decode. Attack is direct C1, action100. */
export function normalAttack(packet: Buffer, wireType: number) {
  if (
    wireType !== 0xc1 ||
    packet.length !== 7 ||
    packet[0] !== 0xc1 ||
    packet[1] !== 7 ||
    packet[2] !== 0x15 ||
    packet[5] !== 100 ||
    packet[6]! > 7
  )
    throw Error("Unsupported normal attack packet");
  const target = packet.readUInt16BE(3);
  actorId(target);
  return Object.freeze({ target, direction: packet[6]! });
}
/** ProtocolAttack.cpp GCDamageSend. Source truncates damage to16 bits and only
 * masks its upper three bits when a damage flag is actually supplied. */
export function damagePacket(target: number, damage: number, flags = 0, reaction = false) {
  actorId(target);
  integer(damage, 2147483647);
  if (![0, 0x20, 0x40, 0x80, 0x10].includes(flags)) throw Error("Invalid damage flags");
  const packet = Buffer.from([
    0xc1,
    7,
    0x15,
    (target >>> 8) | (reaction ? 128 : 0),
    target & 255,
    (damage >>> 8) & 255,
    damage & 255,
  ]);
  if (flags) packet[5] = (packet[5]! & 31) | flags;
  return packet;
}
/** GCActionSend only broadcasts to other visible clients for own attacks. */
export function attackActionPacket(actor: number, direction: number) {
  actorId(actor);
  integer(direction, 7);
  return Buffer.from([0xc1, 7, 0x18, actor >>> 8, actor & 255, direction, 100]);
}
export function deathPacket(target: number) {
  actorId(target);
  return Buffer.from([0xc1, 5, 0x17, target >>> 8, target & 255]);
}
/** Plain template only: GCKillPlayerExpSend requires encodeServerC3 on egress.
 * Both experience and final damage are source low16-bit fields. */
export function killExperiencePacket(target: number, experience: number, damage: number, reaction = false) {
  actorId(target);
  integer(experience, 0xffffffff);
  integer(damage, 2147483647);
  return Buffer.from([
    0xc1,
    9,
    0x16,
    (target >>> 8) | (reaction ? 128 : 0),
    target & 255,
    (experience >>> 8) & 255,
    experience & 255,
    (damage >>> 8) & 255,
    damage & 255,
  ]);
}
