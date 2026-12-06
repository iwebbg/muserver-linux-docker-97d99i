import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
export interface MoveDestination {
  readonly name: string;
  readonly map: number;
  readonly x: number;
  readonly y: number;
  readonly x2: number;
  readonly y2: number;
  readonly minLevel: number;
  readonly price: number;
  readonly minResets: number;
  readonly minGrandResets: number;
  readonly vipOnly: 0 | 1;
}
/** config/commands/MoveSystem.json, the named-field form of DTData/MoveSystem.dat. Names are unique
 * lowercase words; (x,y) and (x2,y2) are two corners in either order (five source rows list y2 below y) inside the 256x256 map; every number is a bounded integer. */
export function parseMoveSystem(json: unknown): ReadonlyMap<string, MoveDestination> {
  const rows = (json as { destinations?: unknown })?.destinations;
  if (!Array.isArray(rows) || rows.length > 200) throw Error("Invalid move system table");
  const table = new Map<string, MoveDestination>();
  const integer = (value: unknown, minimum: number, maximum: number) =>
    Number.isInteger(value) && (value as number) >= minimum && (value as number) <= maximum;
  for (const row of rows) {
    const r = row as MoveDestination;
    if (
      typeof r?.name !== "string" ||
      !/^[a-z][a-z0-9]{0,23}$/.test(r.name) ||
      table.has(r.name) ||
      !integer(r.map, 0, 16) ||
      ![r.x, r.y, r.x2, r.y2].every((n) => integer(n, 0, 255)) ||
      !integer(r.minLevel, 1, 400) ||
      !integer(r.price, 0, 2000000000) ||
      !integer(r.minResets, 0, 2147483647) ||
      !integer(r.minGrandResets, 0, 2147483647) ||
      (r.vipOnly !== 0 && r.vipOnly !== 1)
    )
      throw Error("Invalid move destination");
    table.set(r.name, Object.freeze({ ...r }));
  }
  return table;
}
export async function readMoveSystem(directory = process.env.MU_COMMANDS_DIR ?? "config/commands") {
  return parseMoveSystem(JSON.parse(await readFile(resolve(directory, "MoveSystem.json"), "utf8")));
}
