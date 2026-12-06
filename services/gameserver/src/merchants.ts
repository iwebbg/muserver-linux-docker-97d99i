import type { NpcBuffer } from "./config/npc-buffers.ts";
import type { MonsterSpawn } from "./monsters.ts";
export interface Merchant {
  id: number;
  definition: number;
  map: number;
  x: number;
  y: number;
  direction: number;
  /** Shop number, 11 for the vault, -1 for an NPC buffer. */
  shop: number;
  /** The DTData/NPCBuffers.dat row when this NPC is a buffer. */
  buffer?: NpcBuffer;
}
/** Legacy source-text comparator used by tests. Runtime activation consumes validated
 * operator JSON through merchantsFromSpawns, with no legacy-file fallback. */
export function parseMerchants(text: string): Merchant[] {
  const rows: MonsterSpawn[] = [];
  let section: number | null = null;
  for (const raw of text.replace(/^\uFEFF/, "").split(/\r?\n/)) {
    const line = raw.replace(/\/\/.*$/, "").trim();
    if (!line) continue;
    if (section === null) {
      if (!/^[0-4]$/.test(line)) throw Error("Invalid spawn section");
      section = Number(line);
      continue;
    }
    if (line === "end") {
      section = null;
      continue;
    }
    if (section !== 0) continue;
    const fields = line.split(/\s+/);
    if (fields.length !== 6 || !fields.every((v) => /^-?\d+$/.test(v))) throw Error("Invalid static spawn");
    const [definition, map, radius, x, y, direction] = fields.map(Number);
    rows.push({
      section: 0,
      definition: definition!,
      map: map!,
      distance: radius!,
      x: x!,
      y: y!,
      direction: direction!,
    });
  }
  if (section !== null) throw Error("Incomplete spawn script");
  return merchantsFromSpawns(rows);
}
export function merchantsFromSpawns(rows: readonly MonsterSpawn[]): Merchant[] {
  const result: Merchant[] = [];
  for (const row of rows) {
    if (row.section !== 0) continue;
    const { definition, map, distance, x, y, direction } = row;
    const shop =
      definition === 240 && [0, 2, 3, 4].includes(map!)
        ? 11
        : definition === 243 && map === 3
          ? 9
          : definition === 253 && map === 0
            ? 5
            : definition === 251 && map === 0
              ? 0
              : definition === 254 && map === 0
                ? 2
                : null;
    if (shop === null) continue;
    if (
      distance !== 0 ||
      ![x, y].every((n) => Number.isInteger(n) && n! >= 0 && n! <= 255) ||
      !Number.isInteger(direction) ||
      direction! < 0 ||
      direction! > 7 ||
      result.length >= 100
    )
      throw Error("Invalid merchant spawn");
    result.push({
      id: 1 + result.length,
      definition: definition!,
      map: map!,
      x: x!,
      y: y!,
      direction: direction!,
      shop,
    });
  }
  if (new Set(result.map((m) => `${m.map}:${m.x}:${m.y}`)).size !== result.length)
    throw Error("Duplicate merchant spawn");
  return result;
}

export function merchantPacket(merchants: readonly Merchant[]) {
  const out = Buffer.alloc(5 + merchants.length * 12);
  out[0] = 0xc2;
  out.writeUInt16BE(out.length, 1);
  out[3] = 0x13;
  out[4] = merchants.length;
  merchants.forEach((m, i) => {
    const at = 5 + i * 12;
    out.writeUInt16BE(m.id | 0x8000, at);
    out[at + 2] = m.definition;
    out[at + 6] = out[at + 8] = m.x;
    out[at + 7] = out[at + 9] = m.y;
    out[at + 10] = m.direction << 4;
  });
  return out;
}
/** Buffer NPCs of config/commands/NPCBuffers.json: ids continue after the shop/vault NPCs and a cell already
 * taken by another NPC of the same map is refused. */
export function bufferMerchants(rows: readonly NpcBuffer[], existing: readonly Merchant[]): Merchant[] {
  const taken = new Set(existing.map((m) => `${m.map}:${m.x}:${m.y}`)),
    result: Merchant[] = [];
  let id = existing.reduce((max, m) => Math.max(max, m.id), 0);
  for (const row of rows) {
    const cell = `${row.map}:${row.x}:${row.y}`;
    if (taken.has(cell)) throw Error("NPC buffer overlaps another NPC");
    taken.add(cell);
    if (++id > 0x7fff) throw Error("Too many NPCs");
    result.push({
      id,
      definition: row.npc,
      map: row.map,
      x: row.x,
      y: row.y,
      direction: row.direction,
      shop: -1,
      buffer: row,
    });
  }
  return result;
}
