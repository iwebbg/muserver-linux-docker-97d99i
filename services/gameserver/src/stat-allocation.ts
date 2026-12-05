import { validateHero, mapEntry, type Hero } from "./character-packets.ts";
import { statNames, statReplyFields } from "./stat-command.ts";
export function statAllocation(packet: Buffer, wireType: number) {
  if (
    wireType !== 0xc1 ||
    packet.length !== 5 ||
    packet[0] !== 0xc1 ||
    packet[1] !== 5 ||
    packet[2] !== 0xf3 ||
    packet[3] !== 6 ||
    packet[4]! > 3
  )
    throw Error("Unsupported stat allocation request");
  return packet[4]!;
}
export function statAllocationReply(hero: Hero, result: any, revision: number, stat: number) {
  if (
    !result ||
    typeof result.ok !== "boolean" ||
    !Number.isInteger(stat) ||
    stat < 0 ||
    stat > 3 ||
    result.revision !== revision + (result.ok ? 1 : 0) ||
    result.Inventory !== hero.Inventory
  )
    throw Error("Invalid stat allocation reply");
  const next = validateHero({ ...hero, ...Object.fromEntries(statReplyFields.map((f) => [f, result[f]])) }),
    packet = Buffer.alloc(10);
  packet.set([0xc1, 10, 0xf3, 6]);
  if (!result.ok) {
    if (statReplyFields.some((f) => next[f] !== hero[f])) throw Error("Uncommitted stat allocation mutation");
    return { next, packet };
  }
  const MaxLife = stat === 2 ? Math.fround(Math.fround(hero.MaxLife) + [1, 3, 2, 2][hero.Class >> 4]!) : hero.MaxLife,
    MaxMana = stat === 3 ? Math.fround(Math.fround(hero.MaxMana) + [2, 1, 1.5, 2][hero.Class >> 4]!) : hero.MaxMana;
  if (
    hero.LevelUpPoint < 1 ||
    statNames.some((f, i) => next[f] !== hero[f] + (i === stat ? 1 : 0) || next[f] > 32767) ||
    next.LevelUpPoint !== hero.LevelUpPoint - 1 ||
    next.Money !== hero.Money ||
    next.Life !== hero.Life ||
    next.Mana !== hero.Mana ||
    next.MaxLife !== MaxLife ||
    next.MaxMana !== MaxMana
  )
    throw Error("Invalid one-point stat delta");
  packet[4] = 16 + stat;
  if (stat === 2 || stat === 3) packet.writeUInt16LE(Math.trunc(stat === 2 ? next.MaxLife : next.MaxMana) & 65535, 6);
  mapEntry(next, result.levelRules).copy(packet, 8, 36, 38);
  return { next, packet };
}
