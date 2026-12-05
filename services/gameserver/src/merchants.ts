import { readFile, stat } from "node:fs/promises";
import { resolve } from "node:path";
export interface Merchant {
  id: number;
  definition: number;
  map: number;
  x: number;
  y: number;
  direction: number;
  shop: number;
}
/** MonsterSetBase.txt section0 static NPCs. Supported merchants: Lorencia Potion Girl/Blacksmith, Noria Craftsman and source Vault Keepers.
 * user.cpp gObjSetMonster maps253 to shop5,251 to shop0 and243 to shop9. No monster AI/event NPC placeholders. */
export function parseMerchants(text: string): Merchant[] {
  const result: Merchant[] = [];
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
    const shop =
      definition === 240 && [0, 2, 3, 4].includes(map!)
        ? 11
        : definition === 243 && map === 3
          ? 9
          : definition === 253 && map === 0
            ? 5
            : definition === 251 && map === 0
              ? 0
              : null;
    if (shop === null) continue;
    if (
      radius !== 0 ||
      ![x, y].every((n) => n! >= 0 && n! <= 255) ||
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
  if (section !== null) throw Error("Incomplete spawn script");
  if (new Set(result.map((m) => `${m.map}:${m.x}:${m.y}`)).size !== result.length)
    throw Error("Duplicate merchant spawn");
  return result;
}
export async function readMerchants(directory: string) {
  const path = resolve(directory, "MonsterSetBase.txt");
  if ((await stat(path)).size > 1048576) throw Error("Spawn file size limit");
  return parseMerchants(new TextDecoder("euc-kr").decode(await readFile(path)));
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
