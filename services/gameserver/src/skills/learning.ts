import { createHash } from "node:crypto";
import { skillClassAllowed, skillRequiredEnergy, skillFingerprint, type SkillDefinition } from "./definitions.ts";
import type { ItemDefinition } from "../items/definitions.ts";
export const learnableScrolls: ReadonlySet<number> = new Set([
  480, 481, 482, 483, 484, 485, 486, 487, 488, 489, 490, 491, 492, 493, 495,
]);
/** Orbs teach their source skill (MagicInf.cpp GetSkillNumberInex, group 12). Unmapped group-12
 * items are refused; the source would have taught Poison for them. */
export const learnableOrbs: ReadonlyMap<number, number> = new Map([
  [391, 41],
  [392, 26],
  [393, 27],
  [394, 28],
  [396, 42],
  [397, 47],
  [400, 55],
  [401, 52],
  [402, 51],
  [403, 43],
]);
export function learnedSkillId(definition: number): number | null {
  if (learnableScrolls.has(definition)) return definition - 479;
  return learnableOrbs.get(definition) ?? null;
}
export interface ScrollLearner {
  Class: number;
  Life: number;
  Strength: number;
  Dexterity: number;
  Energy: number;
  Inventory: string;
  MagicList: string;
}
export function scrollFingerprint(item: Readonly<ItemDefinition>, skill: SkillDefinition) {
  return createHash("sha256")
    .update(
      JSON.stringify([item.id, item.level, item.strength, item.agility, ...item.classes, skillFingerprint(skill)]),
    )
    .digest("hex");
}
/** ProtocolUseItem CGUseItemRecv + UserMagic gObjMagicAdd, plain level0
 * Poison/Meteorite/Lightning/Fire Ball/Flame/Teleport/Ice/Twister/Evil Spirits/Hell Fire/Power Wave/Blast/Inferno scrolls. Learning checks energy, not hero level.
 * Other scroll/orb handlers and nonzero item options remain separate work. */
export function learnScroll(hero: ScrollLearner, slot: number, item: Readonly<ItemDefinition>, skill: SkillDefinition) {
  if (!/^([a-f0-9]{2}){760}$/.test(hero.Inventory) || !/^([a-f0-9]{2}){60}$/.test(hero.MagicList))
    throw Error("Invalid scroll learner blobs");
  const refused = (reason: string, refill = false) => ({
    ok: false,
    reason,
    refill,
    Inventory: hero.Inventory,
    MagicList: hero.MagicList,
    skillSlot: null as number | null,
    skill: null as number | null,
  });
  if (!Number.isInteger(slot) || slot < 12 || slot >= 76 || hero.Life <= 0) return refused("invalid_scroll_use", true);
  const bytes = Buffer.from(hero.Inventory, "hex"),
    offset = slot * 10,
    definition = bytes[offset]! | ((bytes[offset + 7]! & 128) << 1);
  if (
    learnedSkillId(definition) === null ||
    item.id !== definition ||
    skill.id !== learnedSkillId(definition) ||
    bytes[offset + 1] !== 0 ||
    (bytes[offset + 7]! & 127) !== 0
  )
    return refused("unsupported_scroll", true);
  // CItem::Convert assigns the int32 formula to WORD fields (plain level0).
  const requirement = (factor: number) =>
    factor ? (Math.trunc(Math.imul(factor, item.level) / 100) * 3 + 20) & 65535 : 0;
  if (hero.Strength < requirement(item.strength) || hero.Dexterity < requirement(item.agility))
    return refused("scroll_item_requirements", true);
  if (![0, 1, 16, 17, 32, 33, 48].includes(hero.Class)) return refused("scroll_class");
  const rule = item.classes[hero.Class >> 4] ?? 0;
  if (rule === 0 || (rule > 1 && rule !== (hero.Class & 1) + 1) || !skillClassAllowed(skill, hero.Class))
    return refused("scroll_class");
  const energy = skillRequiredEnergy(skill);
  if (energy < 0 || hero.Energy < energy) return refused("scroll_energy");
  const magic = Buffer.from(hero.MagicList, "hex");
  if (Array.from({ length: 20 }, (_, i) => magic[i * 3]).includes(skill.id)) return refused("already_learned");
  const skillSlot = Array.from({ length: 20 }, (_, i) => i).find((i) => magic[i * 3] === 255);
  if (skillSlot === undefined) return refused("full_magic_list");
  magic.set([skill.id, 0, 0], skillSlot * 3);
  bytes.fill(255, offset, offset + 10);
  return {
    ok: true,
    reason: null,
    refill: false,
    Inventory: bytes.toString("hex"),
    MagicList: magic.toString("hex"),
    skillSlot,
    skill: skill.id,
  };
}
