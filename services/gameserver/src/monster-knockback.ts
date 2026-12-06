import { monsterDirections } from "./monster-path.ts";
/** Ordinary monster branch of UserAttack::gObjBackSpring. The attacker CURRENT
 * direction selects one tile, reversed by rand()%3==0. Stand/safe/wall/blocked
 * bits1/2/4/8 all refuse. Map/identity admission belongs to the world owner. */
export function monsterBackSpring(
  position: { x: number; y: number },
  direction: number,
  attr: (x: number, y: number) => number,
  roll: (size: number) => number,
) {
  if (
    !Number.isInteger(direction) ||
    direction < 0 ||
    direction > 7 ||
    ![position.x, position.y].every((n) => Number.isInteger(n) && n >= 0 && n <= 255)
  )
    throw Error("Invalid monster knockback state");
  const draw = roll(3);
  if (!Number.isInteger(draw) || draw < 0 || draw > 2) throw Error("Invalid knockback random source");
  const selected = draw === 0 ? (direction + 4) % 8 : direction,
    [dx, dy] = monsterDirections[selected]!,
    x = position.x + dx,
    y = position.y + dy;
  if (x < 0 || y < 0 || x > 255 || y > 255 || (attr(x, y) & 15) !== 0) return null;
  return Object.freeze({ x, y });
}
