import { resolve } from "node:path";
import { readJsonResource } from "./config/json-resource.ts";
/** Gate.cpp CGate rows: BYTE-sized fields, MAX_GATE=256. Flag is retained for the
 * operator table; CheckGateLevel/GetGate never read it. */
export interface Gate {
  readonly gate: number;
  readonly flag: number;
  readonly map: number;
  readonly startX: number;
  readonly startY: number;
  readonly endX: number;
  readonly endY: number;
  readonly targetGate: number;
  readonly direction: number;
  readonly level: number;
}
const fields = ["gate", "flag", "map", "startX", "startY", "endX", "endY", "targetGate", "direction", "level"] as const;
export function parseGates(document: unknown): ReadonlyMap<number, Readonly<Gate>> {
  const invalid = (): never => {
    throw Error("Invalid Gate.json");
  };
  if (!document || typeof document !== "object" || Array.isArray(document)) invalid();
  const root = document as Record<string, unknown>;
  if (Object.keys(root).some((key) => key !== "_comment" && key !== "gates") || !Array.isArray(root.gates)) invalid();
  if (root._comment !== undefined && (typeof root._comment !== "string" || root._comment.length > 4096)) invalid();
  const rows = root.gates as unknown[];
  if (rows.length > 256) invalid();
  const result = new Map<number, Readonly<Gate>>();
  for (const value of rows) {
    if (!value || typeof value !== "object" || Array.isArray(value)) invalid();
    const row = value as Record<string, unknown>;
    if (
      Object.keys(row).some((key) => key !== "_comment" && !(fields as readonly string[]).includes(key)) ||
      fields.some((key) => !Object.hasOwn(row, key)) ||
      (row._comment !== undefined && (typeof row._comment !== "string" || row._comment.length > 4096))
    )
      invalid();
    const gate = Object.fromEntries(
      fields.map((key) => {
        const n = row[key];
        if (typeof n !== "number" || !Number.isInteger(n) || n < 0 || n > 255) invalid();
        return [key, n];
      }),
    ) as unknown as Gate;
    if (result.has(gate.gate)) invalid();
    result.set(gate.gate, Object.freeze(gate));
  }
  for (const gate of result.values()) if (gate.targetGate !== 0 && !result.has(gate.targetGate)) invalid();
  return result;
}
export async function readGates(directory = "config/gates") {
  return parseGates(await readJsonResource(resolve(directory, "Gate.json")));
}
export interface GateDestination {
  readonly gate: number;
  readonly map: number;
  readonly x: number;
  readonly y: number;
  readonly direction: number;
  readonly level: number;
}
/** CGate::CheckGateLevel without the position rectangle. Magic Gladiators use
 * two thirds of a nonzero level, using integer division before multiplication. */
export function gateRequiredLevel(gate: Readonly<Gate>, magicGladiator: boolean) {
  return magicGladiator && gate.level !== 0 ? Math.trunc(gate.level / 3) * 2 : gate.level;
}
/** CGate::GetGate. Source passes the caller's initial mapNumber=0 by reference, so
 * the ten-try blocked-cell test reads Map 0 terrain, not the destination map; the
 * tenth draw is kept even when it was blocked. Each axis consumes one rand() only
 * when the area is wider than one cell and excludes the end coordinate. */
export function gateDestination(
  gates: ReadonlyMap<number, Readonly<Gate>>,
  number: number,
  random: () => number,
  mapZero: Buffer | undefined,
): GateDestination | null {
  if (!gates.has(number)) return null;
  const target = gates.get(number)!.targetGate,
    gate = gates.get(target === 0 ? number : target)!;
  let x = gate.startX,
    y = gate.startY;
  for (let loop = 0; loop < 10; loop++) {
    const draw = (): number => {
      const value = random();
      if (!Number.isInteger(value) || value < 0 || value > 32767) throw Error("Invalid gate random source");
      return value;
    };
    x = gate.endX - gate.startX > 0 ? gate.startX + (draw() % (gate.endX - gate.startX)) : gate.startX;
    y = gate.endY - gate.startY > 0 ? gate.startY + (draw() % (gate.endY - gate.startY)) : gate.startY;
    const attribute = mapZero?.[y * 256 + x] ?? 0;
    if ((attribute & 0x0e) === 0) break;
  }
  return { gate: gate.gate, map: gate.map, x, y, direction: gate.direction, level: gate.level };
}
