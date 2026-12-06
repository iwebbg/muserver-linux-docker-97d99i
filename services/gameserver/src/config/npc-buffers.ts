import { resolve } from "node:path";
import { readJsonResource } from "./json-resource.ts";
/** The four buffer kinds of DTData/NPCBuffers.dat column [2]. */
export const NPC_BUFFER_TYPES = Object.freeze({ swellOfLife: 1, manaShield: 2, defense: 3, damage: 4 });
export interface NpcBuffer {
  readonly npc: number;
  readonly type: 1 | 2 | 3 | 4;
  readonly map: number;
  readonly x: number;
  readonly y: number;
  readonly direction: number;
  /** Zen charged per use. */
  readonly price: number;
  readonly vipOnly: 0 | 1;
  /** 0 = no limit for every max* field. */
  readonly minLevel: number;
  readonly maxLevel: number;
  readonly minResets: number;
  readonly maxResets: number;
  readonly minGrandResets: number;
  readonly maxGrandResets: number;
  /** The NPC greeting of the source table (loaded and validated; not displayed yet). */
  readonly message: string;
}
const bounded = (v: unknown, min: number, max: number): v is number =>
  typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;
/** config/commands/NPCBuffers.json, the named-field form of DTData/NPCBuffers.dat. */
export function parseNpcBuffers(json: unknown): readonly NpcBuffer[] {
  const rows = (json as { rows?: unknown })?.rows;
  if (!Array.isArray(rows) || rows.length > 100) throw Error("Invalid NPC buffer table");
  const cells = new Set<string>();
  return Object.freeze(
    rows.map((r: NpcBuffer) => {
      if (
        !bounded(r?.npc, 0, 255) ||
        !bounded(r.type, 1, 4) ||
        !bounded(r.map, 0, 255) ||
        !bounded(r.x, 0, 255) ||
        !bounded(r.y, 0, 255) ||
        !bounded(r.direction, 0, 7) ||
        !bounded(r.price, 0, 2000000000) ||
        !bounded(r.vipOnly, 0, 1) ||
        !bounded(r.minLevel, 0, 400) ||
        !bounded(r.maxLevel, 0, 400) ||
        !bounded(r.minResets, 0, 2147483647) ||
        !bounded(r.maxResets, 0, 2147483647) ||
        !bounded(r.minGrandResets, 0, 2147483647) ||
        !bounded(r.maxGrandResets, 0, 2147483647) ||
        (r.maxLevel !== 0 && r.minLevel > r.maxLevel) ||
        (r.maxResets !== 0 && r.minResets > r.maxResets) ||
        (r.maxGrandResets !== 0 && r.minGrandResets > r.maxGrandResets) ||
        typeof r.message !== "string" ||
        r.message.length > 100
      )
        throw Error("Invalid NPC buffer row");
      const cell = `${r.map}:${r.x}:${r.y}`;
      if (cells.has(cell)) throw Error("Duplicate NPC buffer position");
      cells.add(cell);
      return Object.freeze({ ...r });
    }),
  );
}
export async function readNpcBuffers(directory = process.env.MU_COMMANDS_DIR ?? "/config/commands") {
  return parseNpcBuffers(await readJsonResource(resolve(directory, "NPCBuffers.json")));
}
