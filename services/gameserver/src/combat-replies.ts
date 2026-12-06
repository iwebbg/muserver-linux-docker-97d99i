import { withWingBonus } from "./wing-bonus.ts";
import { regenerateMana, manaRegenerationPacket } from "./mana-regeneration.ts";
import { validateHero, mapEntry, type Hero } from "./character-packets.ts";
import type { CombatCost, ExperienceAward } from "./pve-combat.ts";
import { killExperiencePacket } from "./normal-combat.ts";
export function combatCostReply(hero: Hero, result: any, revision: number, cost: CombatCost) {
  if (
    !result ||
    typeof result.ok !== "boolean" ||
    result.revision !== revision + (result.ok ? 1 : 0) ||
    !Array.isArray(result.changes) ||
    result.changes.length > 2
  )
    throw Error("Invalid combat cost reply");
  const next = validateHero({ ...hero, Inventory: result.Inventory });
  if (!result.ok) {
    if (next.Inventory !== hero.Inventory || result.changes.length) throw Error("Uncommitted combat cost mutation");
    return { next, packets: [] as Buffer[] };
  }
  const bytes = Buffer.from(hero.Inventory, "hex"),
    expected = Buffer.from(bytes),
    packets: Buffer[] = [];
  const definition = (slot: number) => bytes[slot * 10]! | ((bytes[slot * 10 + 7]! & 128) << 1);
  const r = definition(0),
    ammoSlot = cost.ammo ? ((r >= 136 && r < 143) || r === 144 ? 1 : 0) : null;
  const slots = [ammoSlot, cost.wear].filter((s): s is number => s !== null);
  if (new Set(slots).size !== slots.length || result.changes.length !== slots.length)
    throw Error("Invalid combat cost slots");
  result.changes.forEach((change: any, i: number) => {
    const slot = slots[i]!,
      durability = bytes[slot * 10 + 2]! - 1,
      removed = slot === ammoSlot && durability === 0;
    if (change?.slot !== slot || durability < 0 || change.durability !== durability || change.removed !== removed)
      throw Error("Invalid combat cost delta");
    if (removed) expected.fill(255, slot * 10, slot * 10 + 10);
    else expected[slot * 10 + 2] = durability;
    // UserAttack consumes the last ammo with2A(quantity0) BEFORE28(delete).
    packets.push(Buffer.from([0xc1, 6, 0x2a, slot, durability, 0]));
    if (removed) packets.push(Buffer.from([0xc1, 5, 0x28, slot, 0]));
  });
  if (expected.toString("hex") !== next.Inventory) throw Error("Invalid combat inventory delta");
  return { next, packets };
}
const progression = ["cLevel", "Experience", "LevelUpPoint", "Life", "MaxLife", "Mana", "MaxMana"] as const;
export function experienceReply(hero: Hero, result: any, revision: number, award: ExperienceAward) {
  if (
    !result ||
    typeof result.ok !== "boolean" ||
    typeof result.leveled !== "boolean" ||
    result.revision !== revision + (result.ok ? 1 : 0) ||
    result.Inventory !== hero.Inventory
  )
    throw Error("Invalid experience reply");
  const next = validateHero({ ...hero, ...Object.fromEntries(progression.map((key) => [key, result[key]])) });
  if (!result.ok) {
    if (result.gained !== 0 || result.leveled || progression.some((key) => next[key] !== hero[key]))
      throw Error("Uncommitted experience mutation");
    return { next, packets: [] as Buffer[] };
  }
  if (
    result.gained !== award.experience ||
    next.cLevel !== hero.cLevel + (result.leveled ? 1 : 0) ||
    !Number.isInteger(next.LevelUpPoint)
  )
    throw Error("Invalid experience award");
  if (award.preserveMana && next.Mana !== hero.Mana) throw Error("Spell level-up changed captured Mana");
  // mapEntry already verifies authenticated point rules and derives BP/fruit
  // limits. GCLevelUpMsgSend takes BYTE points before assigning its WORD field.
  const entry = mapEntry(next, result.levelRules),
    packets: Buffer[] = [];
  if (result.leveled) {
    const packet = Buffer.alloc(18);
    packet.set([0xc1, 18, 0xf3, 5]);
    packet.writeUInt16LE(next.cLevel, 4);
    packet.writeUInt16LE(next.LevelUpPoint & 255, 6);
    for (const [from, to] of [
      [28, 8],
      [32, 10],
      [36, 12],
      [46, 14],
      [48, 16],
    ])
      entry.copy(packet, to!, from!, from! + 2);
    packets.push(packet);
  }
  packets.push(killExperiencePacket(award.target, award.experience, award.damage));
  return { next, packets };
}

/** Validate exact authorized HP/durability delta before mutating the world. */
export function receivedDamageReply(
  hero: Hero,
  result: any,
  revision: number,
  hit: { damage: number; wear: number | null; mana?: number },
) {
  if (
    !result ||
    typeof result.ok !== "boolean" ||
    result.revision !== revision + (result.ok ? 1 : 0) ||
    !Array.isArray(result.changes) ||
    (result.ok && hit.mana !== undefined && result.Mana !== hit.mana)
  )
    throw Error("Invalid received damage reply");
  const next = validateHero({
      ...hero,
      Life: result.Life,
      Inventory: result.Inventory,
      ...(result.ok && hit.mana !== undefined ? { Mana: hit.mana } : {}),
    }),
    packets: Buffer[] = [];
  if (!result.ok) {
    if (next.Life !== hero.Life || next.Inventory !== hero.Inventory || result.damage !== 0 || result.changes.length)
      throw Error("Uncommitted received damage mutation");
    return { next, packets };
  }
  const expectedLife = Math.max(0, Math.fround(Math.fround(hero.Life) - Math.fround(hit.damage))),
    bytes = Buffer.from(hero.Inventory, "hex");
  if (
    next.Life !== expectedLife ||
    result.damage !== hit.damage ||
    result.changes.length !== (hit.wear === null ? 0 : 1)
  )
    throw Error("Invalid received damage delta");
  if (hit.wear !== null) {
    const slot = hit.wear,
      durability = bytes[slot * 10 + 2]! - 1,
      change = result.changes[0];
    if (durability < 0 || change?.slot !== slot || change?.durability !== durability)
      throw Error("Invalid armor wear delta");
    bytes[slot * 10 + 2] = durability;
    packets.push(Buffer.from([0xc1, 6, 0x2a, slot, durability, 0]));
  }
  if (bytes.toString("hex") !== next.Inventory) throw Error("Invalid received damage inventory");
  return { next, packets };
}

export function respawnReply(
  hero: Hero,
  result: any,
  revision: number,
  position: { map: number; x: number; y: number; direction: number },
  positionRevision: number,
  ability?: number,
) {
  if (
    hero.Life !== 0 ||
    !result ||
    result.ok !== true ||
    result.revision !== revision + 1 ||
    result.positionRevision !== positionRevision ||
    result.Inventory !== hero.Inventory ||
    result.Experience !== hero.Experience ||
    result.Money !== hero.Money ||
    result.Life !== Math.fround(withWingBonus(hero).MaxLife) ||
    result.Mana !== Math.fround(withWingBonus(hero).MaxMana) ||
    result.MaxLife !== hero.MaxLife ||
    result.MaxMana !== hero.MaxMana ||
    result.MapNumber !== position.map ||
    result.MapPosX !== position.x ||
    result.MapPosY !== position.y ||
    result.MapDir !== position.direction
  )
    throw Error("Invalid respawn reply");
  const next = validateHero({
      ...hero,
      Life: result.Life,
      Mana: result.Mana,
      MapNumber: result.MapNumber,
      MapPosX: result.MapPosX,
      MapPosY: result.MapPosY,
      MapDir: result.MapDir,
    }),
    entry = mapEntry(next, result.levelRules),
    packet = Buffer.alloc(24);
  packet.set([0xc1, 24, 0xf3, 4, position.x, position.y, position.map, position.direction]);
  packet.writeUInt16LE(Math.trunc(next.Life) & 65535, 8);
  packet.writeUInt16LE(Math.trunc(next.Mana) & 65535, 10);
  if (ability !== undefined) {
    if (!Number.isInteger(ability) || ability < 0 || ability > 65535) throw Error("Invalid respawn ability");
    packet.writeUInt16LE(ability, 12);
  } else entry.copy(packet, 12, 34, 36);
  packet.writeUInt32LE(next.Experience, 16);
  packet.writeUInt32LE(next.Money, 20);
  return { next, packet };
}

export function manaRegenerationReply(hero: Hero, result: any, revision: number, ability: number, safe: boolean) {
  const expected = regenerateMana(withWingBonus(hero), ability, safe);
  if (
    !result ||
    result.ok !== expected.changed ||
    result.revision !== revision + (expected.changed ? 1 : 0) ||
    result.Inventory !== hero.Inventory ||
    result.Mana !== expected.Mana ||
    result.Ability !== expected.Ability ||
    result.MaxAbility !== expected.MaxAbility
  )
    throw Error("Invalid mana regeneration reply");
  const next = validateHero({ ...hero, Mana: result.Mana }),
    packet = manaRegenerationPacket(next.Mana, expected.Ability);
  return { next, ability: expected.Ability, packet: expected.changed ? packet : null };
}
