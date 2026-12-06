import { wingBonus } from "./wing-bonus.ts";
export interface Hero {
  Name: string;
  Class: number;
  cLevel: number;
  LevelUpPoint: number;
  Experience: number;
  Strength: number;
  Dexterity: number;
  Vitality: number;
  Energy: number;
  Inventory: string;
  MagicList: string;
  Quest: string;
  Money: number;
  Life: number;
  MaxLife: number;
  Mana: number;
  MaxMana: number;
  MapNumber: number;
  MapPosX: number;
  MapPosY: number;
  MapDir: number;
  PkLevel: number;
  CtlCode: number;
  DbVersion: number;
  slot?: number;
}
export function validateHero(hero: Hero): Hero {
  if (
    !hero ||
    !/^[\x21-\x7e]{4,10}$/.test(hero.Name) ||
    ![0, 1, 16, 17, 32, 33, 48].includes(hero.Class) ||
    hero.DbVersion !== 1 ||
    !Number.isInteger(hero.cLevel) ||
    hero.cLevel < 1 ||
    hero.cLevel > 400 ||
    !/^([a-f0-9]{2}){760}$/.test(hero.Inventory) ||
    !/^([a-f0-9]{2}){60}$/.test(hero.MagicList) ||
    !/^([a-f0-9]{2}){50}$/.test(hero.Quest)
  )
    throw Error("Unsupported character data");
  for (const field of [
    "LevelUpPoint",
    "Strength",
    "Dexterity",
    "Vitality",
    "Energy",
    "Money",
    "Life",
    "MaxLife",
    "Mana",
    "MaxMana",
    "PkLevel",
    "CtlCode",
  ] as const)
    if (!Number.isFinite(hero[field]) || hero[field] < 0 || hero[field] > 2147483647)
      throw Error("Invalid character stat");
  if (!Number.isInteger(hero.Experience) || hero.Experience < 0 || hero.Experience > 0xffffffff)
    throw Error("Unsupported character experience");
  for (const field of ["MapNumber", "MapPosX", "MapPosY", "MapDir"] as const)
    if (!Number.isInteger(hero[field]) || hero[field] < 0 || hero[field] > 255) throw Error("Invalid character map");
  if (hero.MapDir > 7) throw Error("Invalid character direction");
  return hero;
}
function equipment(hero: Hero) {
  const data = Buffer.from(hero.Inventory, "hex");
  return Array.from({ length: 12 }, (_, i) => {
    const at = i * 10,
      type = data[at]! | ((data[at + 7]! & 128) << 1);
    return {
      type,
      index: type & 31,
      empty: type === 511,
      level: (data[at + 1]! >> 3) & 15,
      excellent: data[at + 7]! & 63,
    };
  });
}
const small = (level: number) => (level >= 11 ? 7 : level >= 7 ? level - 4 : level >= 5 ? 2 : level >= 3 ? 1 : 0);
/** DSProtocol.cpp JGCharacterListRequest, DbVersion1; native client 45b3a0 preview layout (standard 97d+99i wings). */
export function appearance(hero: Hero) {
  const slots = equipment(hero),
    out = Buffer.alloc(11),
    [right, left, helm, armor, pants, gloves, boots, wing, helper] = slots;
  out[0] = (((hero.Class >> 4) & 7) << 5) | ((hero.Class & 1) << 4);
  out[1] = right!.empty ? 255 : right!.type & 255;
  out[2] = left!.empty ? 255 : left!.type & 255;
  const h = helm!.empty ? 31 : helm!.index,
    a = armor!.empty ? 31 : armor!.index,
    p = pants!.empty ? 31 : pants!.index,
    g = gloves!.empty ? 31 : gloves!.index,
    b = boots!.empty ? 31 : boots!.index,
    w = wing!.empty ? 3 : wing!.index <= 2 ? wing!.index : 3;
  out[3] = ((h & 15) << 4) | (a & 15);
  out[4] = ((p & 15) << 4) | (g & 15);
  out[5] = ((b & 15) << 4) | (w << 2) | (helper!.empty ? 3 : helper!.index & 3);
  let levels = 0;
  slots.slice(0, 7).forEach((item, i) => {
    if (!item.empty) levels |= small(item.level) << (i * 3);
  });
  out[6] = (levels >>> 16) & 255;
  out[7] = (levels >>> 8) & 255;
  out[8] = levels & 255;
  out[9] =
    (h > 15 ? 128 : 0) |
    (a > 15 ? 64 : 0) |
    (p > 15 ? 32 : 0) |
    (g > 15 ? 16 : 0) |
    (b > 15 ? 8 : 0) |
    (!wing!.empty && wing!.index >= 3 && wing!.index <= 6 ? wing!.index - 2 : 0);
  out[10] = !helper!.empty && (helper!.index & 3) !== 0 ? 1 : 0;
  [helm, armor, pants, gloves, boots, right, left].forEach((item, i) => {
    if (!item!.empty && item!.excellent) out[10]! |= [128, 64, 32, 16, 8, 4, 2][i]!;
  });
  return out;
}
export function characterList(heroes: Hero[]) {
  if (!Array.isArray(heroes) || heroes.length > 5) throw Error("Invalid character roster");
  const out = Buffer.alloc(5 + heroes.length * 26);
  out.set([0xc1, out.length, 0xf3, 0, heroes.length]);
  const used = new Set<number>();
  heroes.forEach((hero, i) => {
    validateHero(hero);
    if (!Number.isInteger(hero.slot) || hero.slot! < 0 || hero.slot! > 4 || used.has(hero.slot!))
      throw Error("Invalid roster slot");
    used.add(hero.slot!);
    const at = 5 + i * 26;
    out[at] = hero.slot!;
    out.write(hero.Name, at + 1, 10, "ascii");
    out.writeUInt16LE(hero.cLevel, at + 12);
    out[at + 14] = hero.CtlCode & 255;
    appearance(hero).copy(out, at + 15);
  });
  return out;
}
export function createResult(result: { result: number; name?: string; slot?: number }) {
  const out = Buffer.alloc(44);
  out.set([0xc1, 44, 0xf3, 1, result.result]);
  if (result.result === 1) {
    out.write(result.name!, 5, 10, "ascii");
    out[15] = result.slot!;
    out.fill(255, 16, 40);
  }
  return out;
}
/** Prodef/DSProtocol.cpp JGGetCharacterInfo, 52-byte 0.97d layout. */
export function mapEntry(hero: Hero, levelRules: { startingLevelUpPoints: number; pointsPerLevel: number }) {
  if (
    !levelRules ||
    !Number.isInteger(levelRules.startingLevelUpPoints) ||
    levelRules.startingLevelUpPoints < 0 ||
    levelRules.startingLevelUpPoints > 65535 ||
    !Number.isInteger(levelRules.pointsPerLevel) ||
    levelRules.pointsPerLevel < 0 ||
    levelRules.pointsPerLevel > 255
  )
    throw Error("Invalid character level rules");
  validateHero(hero);
  const out = Buffer.alloc(52);
  out.set([0xc1, 52, 0xf3, 3, hero.MapPosX, hero.MapPosY, hero.MapNumber, hero.MapDir]);
  const level = hero.cLevel,
    over = level - 255,
    next = ((9 + level) * level * level * 10 + (level > 255 ? (9 + over) * over * over * 1000 : 0)) >>> 0;
  out.writeUInt32LE(hero.Experience >>> 0, 8);
  out.writeUInt32LE(next, 12);
  const s = hero.Strength,
    d = hero.Dexterity,
    v = hero.Vitality,
    e = hero.Energy,
    base = hero.Class >> 4;
  const stats = [
    [18, 18, 15, 30, 60, 60, 1, 2, 1, 2],
    [28, 20, 25, 10, 110, 20, 2, 0.5, 3, 1],
    [22, 25, 20, 15, 80, 30, 1, 1.5, 2, 1.5],
    [26, 26, 26, 26, 110, 60, 1, 1, 2, 2],
  ][base]!;
  const bonus = wingBonus(hero.Inventory),
    maxLife = (v - stats[2]!) * stats[8]! + (level - 1) * stats[6]! + stats[4]! + bonus.life,
    maxMana = (e - stats[3]!) * stats[9]! + (level - 1) * stats[7]! + stats[5]! + bonus.mana;
  const bp = Math.trunc(
    [
      [0.2, 0.3, 0.3, 0.2],
      [0.15, 0.2, 0.3, 1],
      [0.3, 0.2, 0.3, 0.2],
      [0.2, 0.25, 0.3, 0.15],
    ][base]!.reduce((sum, f, i) => sum + f * [s, d, v, e][i]!, 0),
  );
  const fields = [
    [16, hero.LevelUpPoint],
    [18, s],
    [20, d],
    [22, v],
    [24, e],
    [26, Math.max(1, Math.min(hero.Life, maxLife))],
    [28, maxLife],
    [30, Math.max(1, Math.min(hero.Mana, maxMana))],
    [32, maxMana],
    [34, Math.trunc(bp / 2)],
    [36, bp],
  ];
  for (const [at, value] of fields) out.writeUInt16LE(Math.trunc(value!) & 65535, at!);
  out.writeUInt32LE(hero.Money >>> 0, 40);
  out[44] = hero.PkLevel & 255;
  out[45] = hero.CtlCode & 255;
  let expected =
    stats.slice(0, 4).reduce((a, b) => a + b, 0) +
    levelRules.startingLevelUpPoints +
    (level - 1) * levelRules.pointsPerLevel;
  const quest = Buffer.from(hero.Quest, "hex");
  if ((quest[0]! & 3) === 2) expected += 10;
  if (((quest[0]! >> 2) & 3) === 2) expected += 10;
  out.writeInt16LE(((s + d + v + e + hero.LevelUpPoint - expected + 32768) & 65535) - 32768, 46);
  let maxExtra = 2;
  if (level > 350) maxExtra = 0;
  else
    for (let i = 0; i < level; i++)
      if ((i + 1) % 10 === 0) maxExtra += Math.trunc(((i + 11) * 2) / (base === 3 ? 700 : 400)) + 2;
  out.writeInt16LE(maxExtra, 48);
  return out;
}
export function inventory(hero: Hero) {
  const data = Buffer.from(hero.Inventory, "hex"),
    items: Buffer[] = [];
  for (let slot = 0; slot < 76; slot++) {
    const at = slot * 10;
    if (data[at] === 255 && data[at + 7]! & 128) continue;
    items.push(Buffer.from([slot, data[at]!, data[at + 1]!, data[at + 2]!, data[at + 7]!]));
  }
  const out = Buffer.alloc(6 + items.length * 5);
  out[0] = 0xc2;
  out.writeUInt16BE(out.length, 1);
  out.set([0xf3, 0x10, items.length], 3);
  Buffer.concat(items).copy(out, 6);
  return out;
}
export function skills(hero: Hero, magic?: Buffer) {
  const data = magic ?? Buffer.from(hero.MagicList, "hex"),
    rows: number[] = [];
  for (let slot = 0; slot < 20; slot++) {
    const at = slot * 3,
      skill = data[at]!;
    if (skill === 255) continue;
    rows.push(slot, skill, ((data[at + 1]! & 31) << 3) | (skill & 7));
  }
  return Buffer.from([0xc1, 5 + rows.length, 0xf3, 0x11, rows.length / 3, ...rows]);
}
export function options(value: { shortcuts: string; values: number[] }) {
  if (
    !/^[a-f0-9]{20}$/.test(value.shortcuts) ||
    !Array.isArray(value.values) ||
    value.values.length !== 5 ||
    !value.values.every((n) => Number.isInteger(n) && n >= 0 && n <= 255)
  )
    throw Error("Invalid character options");
  return Buffer.concat([
    Buffer.from([0xc1, 19, 0xf3, 0x30]),
    Buffer.from(value.shortcuts, "hex"),
    Buffer.from(value.values),
  ]);
}
/** ProtocolItem.cpp GCItemMoveResultSend; failure payload is opaque, zero it. */
export function inventoryMoveResult(hero: Hero, destination: number, ok: boolean) {
  if (!ok) return Buffer.from([0xc1, 9, 0x24, 255, 0, 0, 0, 0, 0]);
  const bytes = Buffer.from(hero.Inventory, "hex"),
    at = destination * 10;
  return Buffer.from([0xc1, 9, 0x24, 0, destination, bytes[at]!, bytes[at + 1]!, bytes[at + 2]!, bytes[at + 7]!]);
}
/** Client primary428840: right weapon carries raw level; other body slots use
 * the compressed quality code. This is presentation to peers, not an item ACK. */
export function equipmentChange(hero: Hero, id: number, slot: number) {
  const bytes = Buffer.from(hero.Inventory, "hex"),
    at = slot * 10,
    empty = bytes[at] === 255 && (bytes[at + 7]! & 128) !== 0,
    level = empty ? 0 : (bytes[at + 1]! >> 3) & 15;
  return Buffer.from([
    0xc1,
    9,
    0x25,
    id >>> 8,
    id & 255,
    bytes[at]!,
    (slot << 4) | (slot === 0 ? level : small(level)),
    bytes[at + 2]!,
    bytes[at + 7]!,
  ]);
}
