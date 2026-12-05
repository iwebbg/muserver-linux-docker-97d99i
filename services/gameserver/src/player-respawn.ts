import { legacyCombatRandom } from "./normal-combat.ts";
/** Source MapClass constructor/GetMapPos and user.cpp normal player branch.
 * Guild/event resurrection has separate policy and does not enter this helper. */
const rectangles = [
  [130, 116, 151, 137],
  [106, 236, 112, 243],
  [197, 35, 218, 50],
  [174, 101, 187, 125],
  [201, 70, 213, 81],
  [89, 135, 90, 136],
  [89, 135, 90, 136],
  [14, 11, 27, 23],
  [187, 54, 203, 69],
] as const;
export interface RespawnPosition {
  map: number;
  x: number;
  y: number;
  direction: number;
}
export function playerRespawnDue(now: number, at: number) {
  return (Math.trunc(now) - Math.trunc(at)) >>> 0 > 5000;
}
export function playerRespawnPosition(
  map: number,
  x: number,
  y: number,
  direction: number,
  terrain: ReadonlyMap<number, Buffer>,
  random: () => number = legacyCombatRandom,
): RespawnPosition | null {
  if (!Number.isInteger(map) || map < 0 || map > 10 || map === 9) return null;
  const target = map === 0 || map === 1 ? 0 : map === 10 ? 2 : map,
    bytes = terrain.get(target);
  if (!bytes) return null;
  const region = target > 4 && target !== 7 && target !== 8 ? 0 : target,
    [left, top, right, bottom] = rectangles[region]!;
  const roll = (size: number) => {
    const n = random();
    if (!Number.isInteger(n) || n < 0 || n > 32767) throw Error("Invalid player respawn random source");
    return n % size;
  };
  for (let i = 0; i < 50; i++) {
    const nx = left + roll(right - left),
      ny = top + roll(bottom - top);
    if (!(bytes[nx + ny * 256]! & 12)) return { map: target, x: nx, y: ny, direction };
  }
  // Source GetMapPos leaves its reference outputs unchanged after50 failures.
  // Reject its old coordinates if blocked/unavailable on the destination map.
  return Number.isInteger(x) &&
    Number.isInteger(y) &&
    x >= 0 &&
    y >= 0 &&
    x <= 255 &&
    y <= 255 &&
    !(bytes[x + y * 256]! & 12)
    ? { map: target, x, y, direction }
    : null;
}
