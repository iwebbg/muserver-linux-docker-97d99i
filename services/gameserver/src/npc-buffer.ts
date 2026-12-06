import type { NpcBuffer } from "./config/npc-buffers.ts";
/** Messages.ini MSG252..259: "already buffed" and "blessed" text per buffer type. */
export const NPC_BUFFER_TEXTS = Object.freeze({
  1: { already: 252, done: 253 },
  2: { already: 254, done: 255 },
  3: { already: 256, done: 257 },
  4: { already: 258, done: 259 },
});
/** The first unmet condition of a buffer row as [Messages.ini id, value] (MSG244..250), or null. The order (VIP,
 * level, resets, grand resets; minimum before maximum) is an assumption: the original NPC code is not available. */
export function npcBufferRefusal(
  row: NpcBuffer,
  who: { level: number; resets: number; grandResets: number; vip: boolean },
): [number, number?] | null {
  if (row.vipOnly && !who.vip) return [244];
  if (who.level < row.minLevel) return [245, row.minLevel];
  if (row.maxLevel > 0 && who.level > row.maxLevel) return [246, row.maxLevel];
  if (who.resets < row.minResets) return [247, row.minResets];
  if (row.maxResets > 0 && who.resets > row.maxResets) return [248, row.maxResets];
  if (who.grandResets < row.minGrandResets) return [249, row.minGrandResets];
  if (row.maxGrandResets > 0 && who.grandResets > row.maxGrandResets) return [250, row.maxGrandResets];
  return null;
}
