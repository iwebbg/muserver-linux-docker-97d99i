import { constants } from "node:fs";
import { open } from "node:fs/promises";
import { join } from "node:path";
import type { MonsterSettings } from "./config/monsters.ts";
export const monsterNumberFields = [
  "id",
  "rate",
  "level",
  "hp",
  "mp",
  "damageMin",
  "damageMax",
  "defense",
  "magicDefense",
  "attackRating",
  "blocking",
  "moveRange",
  "attackType",
  "attackRange",
  "viewRange",
  "moveSpeed",
  "attackSpeed",
  "regenTime",
  "attribute",
  "itemRate",
  "moneyRate",
  "maxItemLevel",
  "monsterSkill",
] as const;
export type MonsterDefinition = Readonly<Record<(typeof monsterNumberFields)[number], number>> & {
  readonly name: string;
  readonly resistances: readonly number[];
};
export interface MonsterSpawn {
  readonly section: number;
  readonly definition: number;
  readonly map: number;
  readonly distance: number;
  readonly x: number;
  readonly y: number;
  readonly direction: number;
  readonly endX?: number;
  readonly endY?: number;
  readonly count?: number;
}
export interface Monster {
  readonly id: number;
  readonly definition: number;
  readonly attributes: MonsterDefinition;
  readonly spawn: MonsterSpawn;
  readonly map: number;
  x: number;
  y: number;
  direction: number;
  life: number;
  readonly maxLife: number;
  viewState?: number; // Transient source m_ViewSkillState, never operator metadata.
}
function invalid(path: string): never {
  throw Error(`Invalid monster configuration: ${path}`);
}
function object(input: unknown, keys: readonly string[], path: string): Record<string, unknown> {
  if (!input || typeof input !== "object" || Array.isArray(input)) return invalid(path);
  const row = input as Record<string, unknown>;
  if (Object.keys(row).length !== keys.length || keys.some((key) => !Object.hasOwn(row, key))) invalid(path);
  return row;
}
function number(value: unknown, min: number, max: number, path: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < min || value > max) return invalid(path);
  return value;
}
export function parseMonsterDefinitions(input: unknown): ReadonlyMap<number, MonsterDefinition> {
  if (!Array.isArray(input) || input.length > 256) invalid("Monster.json");
  const result = new Map<number, MonsterDefinition>();
  input.forEach((value: unknown, i: number) => {
    const path = `Monster.json[${i}]`,
      row = object(value, [...monsterNumberFields, "name", "resistances"], path);
    const fields = Object.fromEntries(
      monsterNumberFields.map((key) => [key, number(row[key], 0, key === "id" ? 255 : 2147483647, `${path}.${key}`)]),
    ) as Record<(typeof monsterNumberFields)[number], number>;
    if (
      typeof row.name !== "string" ||
      row.name.length < 1 ||
      Buffer.byteLength(row.name, "utf8") > 128 ||
      /[\x00-\x1f\x7f]/.test(row.name)
    )
      invalid(`${path}.name`);
    if (!Array.isArray(row.resistances) || row.resistances.length !== 4) invalid(`${path}.resistances`);
    const resistances = Object.freeze(row.resistances.map((v, j) => number(v, 0, 255, `${path}.resistances[${j}]`)));
    if (fields.damageMin > fields.damageMax || result.has(fields.id)) invalid(path);
    result.set(fields.id, Object.freeze({ ...fields, name: row.name as string, resistances }));
  });
  return result;
}
export function parseMonsterSpawns(input: unknown): readonly MonsterSpawn[] {
  if (!Array.isArray(input) || input.length > 4200) invalid("Spawns.json");
  return Object.freeze(
    input.map((value: unknown, i: number) => {
      const path = `Spawns.json[${i}]`;
      if (!value || typeof value !== "object") invalid(path);
      const section = number((value as Record<string, unknown>).section, 0, 4, `${path}.section`),
        ranged = section === 1 || section === 3,
        row = object(
          value,
          [
            "section",
            "definition",
            "map",
            "distance",
            "x",
            "y",
            "direction",
            ...(ranged ? ["endX", "endY", "count"] : []),
          ],
          path,
        );
      const result = {
        section,
        definition: number(row.definition, 0, 255, `${path}.definition`),
        map: number(row.map, 0, 255, `${path}.map`),
        distance: number(row.distance, 0, 255, `${path}.distance`),
        x: number(row.x, 0, 255, `${path}.x`),
        y: number(row.y, 0, 255, `${path}.y`),
        direction: number(row.direction, -1, 255, `${path}.direction`),
        ...(ranged
          ? {
              endX: number(row.endX, 0, 255, `${path}.endX`),
              endY: number(row.endY, 0, 255, `${path}.endY`),
              count: number(row.count, 1, 4200, `${path}.count`),
            }
          : {}),
      };
      // Source GetPosition uses max(1,end-start), including zero/reversed ranges.
      return Object.freeze(result);
    }),
  );
}
async function readJson(path: string): Promise<unknown> {
  const file = await open(path, constants.O_RDONLY | constants.O_NONBLOCK);
  try {
    const info = await file.stat();
    if (!info.isFile() || info.size > 1048576) invalid(path);
    const bytes = Buffer.alloc(1048577);
    let size = 0;
    while (size < bytes.length) {
      const result = await file.read(bytes, size, bytes.length - size, null);
      if (!result.bytesRead) break;
      size += result.bytesRead;
    }
    if (size > 1048576) invalid(path);
    try {
      return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(0, size)));
    } catch {
      return invalid(path);
    }
  } finally {
    await file.close();
  }
}
export async function readMonsterResources(directory: string) {
  const definitions = parseMonsterDefinitions(await readJson(join(directory, "Monster.json"))),
    spawns = parseMonsterSpawns(await readJson(join(directory, "Spawns.json")));
  return { definitions, spawns };
}
/** GetPosition uses the stored spawn row. Section2's load-time BYTE jitter
 * is already in that row; respawn repeats only its second, signed jitter. */
export function monsterSpawnPosition(
  spawn: MonsterSpawn,
  map: number,
  canPlace: (map: number, x: number, y: number, fixed: boolean) => boolean,
  roll: (size: number) => number,
): { x: number; y: number } | null {
  for (let attempt = 0; attempt < (spawn.section === 0 ? 1 : 100); attempt++) {
    let x = spawn.x,
      y = spawn.y;
    if (spawn.section === 1) {
      x += roll(Math.max(1, spawn.endX! - spawn.x));
      y += roll(Math.max(1, spawn.endY! - spawn.y));
    }
    if (spawn.section === 2) {
      x += -3 + roll(7);
      y += -3 + roll(7);
    }
    if (canPlace(map, x, y, spawn.section === 0)) return { x, y };
  }
  return null;
}
const dormantClasses = new Set([44, 53, 54, 55, 56, 76, 78, 79, 80, 81, 82, 83]);
/** MonsterSetBase.cpp GetPosition; GameMonsterAllAdd and gObjSetMonster gate
 * event maps/classes. No event templates or NPC roles are activated here. */
export function spawnMonsters(
  resources: Awaited<ReturnType<typeof readMonsterResources>>,
  settings: MonsterSettings,
  canPlace: (map: number, x: number, y: number, fixed: boolean) => boolean,
  availableMap: (map: number) => boolean,
  random: () => number = Math.random,
  unplaced?: (spawn: MonsterSpawn) => void,
): Monster[] {
  if (!settings.enabled) return [];
  const result: Monster[] = [];
  let attempts = 0;
  const roll = (size: number) => {
    const n = random();
    if (!Number.isFinite(n) || n < 0 || n >= 1) throw Error("Invalid monster random source");
    return Math.floor(n * size);
  };
  for (const spawn of resources.spawns) {
    if (
      spawn.section >= 3 ||
      spawn.map === 9 ||
      spawn.map >= 11 ||
      spawn.definition >= 200 ||
      dormantClasses.has(spawn.definition) ||
      !availableMap(spawn.map)
    )
      continue;
    const attributes = resources.definitions.get(spawn.definition);
    if (!attributes || spawn.direction > 7) invalid(`active spawn ${spawn.definition}`);
    // Literal float32 reduction from MonsterAttr.cpp;100% produces no live entity.
    const hp =
      attributes.hp -
      Math.trunc(Math.fround(Math.fround(Math.fround(attributes.hp) / 100) * settings.hpReductionPercent));
    if (hp <= 0) continue;
    // LoadSetBase first jitters section2's stored BYTE coordinates; GetPosition
    // later jitters around those coordinates again. Keep both source stages.
    const placement =
      spawn.section === 2
        ? Object.freeze({ ...spawn, x: (spawn.x - 3 + roll(7)) & 255, y: (spawn.y - 3 + roll(7)) & 255 })
        : spawn;
    for (let copy = 0; copy < (spawn.count ?? 1); copy++) {
      if (++attempts > 4200) throw Error("Monster population limit");
      const position = monsterSpawnPosition(placement, spawn.map, canPlace, roll);
      if (!position) {
        if (!unplaced) throw Error(`Cannot place monster ${spawn.definition} on map ${spawn.map}`);
        unplaced(spawn);
        continue;
      }
      result.push({
        id: 512 + result.length,
        definition: spawn.definition,
        attributes,
        spawn: placement,
        map: spawn.map,
        ...position,
        direction: spawn.direction === -1 ? roll(8) : spawn.direction,
        life: hp,
        maxLife: hp,
      });
    }
  }
  return result;
}
/** Existing12-byte source PMSG_MONSTER_VIEWPORTCREATE records, max255 per packet. */
export function monsterPacket(
  monsters: readonly Monster[],
  target: (monster: Monster) => { readonly x: number; readonly y: number } | undefined = () => undefined,
) {
  if (monsters.length > 255) throw Error("Monster packet count limit");
  const packet = Buffer.alloc(5 + monsters.length * 12);
  packet[0] = 0xc2;
  packet.writeUInt16BE(packet.length, 1);
  packet[3] = 0x13;
  packet[4] = monsters.length;
  monsters.forEach((m, i) => {
    const at = 5 + i * 12;
    packet.writeUInt16BE(m.id | 0x8000, at);
    packet[at + 2] = m.definition;
    packet.writeUInt16LE(m.viewState ?? 0, at + 4);
    packet[at + 6] = m.x;
    packet[at + 7] = m.y;
    const destination = target(m);
    packet[at + 8] = destination?.x ?? m.x;
    packet[at + 9] = destination?.y ?? m.y;
    packet[at + 10] = m.direction << 4;
  });
  return packet;
}
