import type { ItemDefinition } from "./items/definitions.ts";
import { dropBaseDurability } from "./monster-drop-lists.ts";
/** The highest monster slot is reserved as the durable ground-reward source of /drop (the DataServer keys world
 * rewards by a source slot of 0..4799 and a rising generation). */
export const GM_DROP_SOURCE = 4799;
export interface GmDrop {
  readonly definition: number;
  readonly level: number;
  readonly durability: number;
  readonly skill: number;
  readonly luck: number;
  readonly option: number;
  readonly excellent: number;
}
/** `/drop GROUP ID LEVEL SKILL LUCK ADD EXC` (MSG155): seven non-negative integers; group 0..15, id 0..31, level 0..15,
 * skill and luck 0/1, add 0..7, excellent 0..63. Returns null for anything else or an item the tables do not have. */
export function parseGmDrop(text: string, items: ReadonlyMap<number, Readonly<ItemDefinition>>): GmDrop | null {
  const parts = text.trim().split(/\s+/);
  if (parts.length !== 7 || !parts.every((p) => /^\d{1,3}$/.test(p))) return null;
  const [group, index, level, skill, luck, option, excellent] = parts.map(Number) as [
    number,
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  if (group > 15 || index > 31 || level > 15 || skill > 1 || luck > 1 || option > 7 || excellent > 63) return null;
  const metadata = items.get(group * 32 + index);
  if (!metadata) return null;
  return Object.freeze({
    definition: metadata.id,
    level,
    durability: dropBaseDurability(metadata, level, excellent) & 255,
    skill,
    luck,
    option,
    excellent,
  });
}
