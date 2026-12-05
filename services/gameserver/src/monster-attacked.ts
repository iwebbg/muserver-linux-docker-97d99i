import type { Actor } from "./world.ts";
import type { Monster } from "./monsters.ts";
import { monsterAttackRange, monsterAttribute, type MonsterMind } from "./monster-ai.ts";
import type { PathCell } from "./monster-path.ts";
/** MapClass::CheckWall2's literal raster/bit order. The source's start variable
 * stays zero, so bit2 applies to every cell, before bit4 (including endpoints). */
export function monsterAttackedWall(
  terrain: Buffer,
  from: PathCell,
  to: PathCell,
  occupied: ReadonlySet<number> = new Set(),
): 1 | 2 | 4 {
  if (
    [from, to].some(
      (p) => !Number.isInteger(p.x) || !Number.isInteger(p.y) || p.x < 0 || p.y < 0 || p.x > 255 || p.y > 255,
    )
  )
    return 4;
  let index = from.x + from.y * 256;
  const px = Math.abs(to.x - from.x),
    py = Math.abs(to.y - from.y),
    nx = to.x < from.x ? -1 : 1,
    ny = to.y < from.y ? -256 : 256,
    length = Math.max(px, py),
    minor = Math.min(px, py),
    d1 = px > py ? ny : nx,
    d2 = px > py ? nx : ny;
  let error = 0;
  for (let count = 0; count <= length; count++) {
    const attr = terrain[index]! | (occupied.has(index) ? 2 : 0);
    if (attr & 2) return 2;
    if (attr & 4) return 4;
    error += minor;
    if (error > Math.trunc(length / 2)) {
      index += d1;
      error -= length;
    }
    index += d2;
  }
  return 1;
}
/** gObjMonsterStateProc case0 for ordinary unsummoned monster vs player.
 * Both m_RecallMon values are -1. In the first close branch the source tests
 * the monster field as bool: -1 is true and the player is NOT a monster.
 * Preserve that no-retarget result, and its rand%3 draw, rather than fixing it. */
export function attackedMonster(
  monster: Monster,
  mind: MonsterMind,
  attacker: Actor,
  moving: boolean,
  attr: (x: number, y: number) => number,
  wall: (target: Actor) => 1 | 2 | 4,
  roll: (size: number) => number,
) {
  if (monsterAttribute(monster) === 0 || attacker.hero.Life <= 0) return;
  if (mind.emotion === 0) {
    mind.emotion = 1;
    mind.count = 10;
  } else if (mind.emotion === 1) mind.count = 10;
  const distance = Math.floor(Math.hypot(monster.x - attacker.hero.MapPosX, monster.y - attacker.hero.MapPosY)),
    range = monsterAttackRange(monster);
  if (!mind.attack && !moving) {
    if (distance <= range) {
      roll(3);
      return;
    }
    if (wall(attacker) === 1 && !(attr(attacker.hero.MapPosX, attacker.hero.MapPosY) & 1) && !mind.enemy)
      mind.enemy = attacker;
  } else {
    // rand is evaluated even while moving, before the PathStartEnd check.
    if (roll(2) === 1 && !moving) {
      if (distance <= range || (mind.enemy && wall(mind.enemy) === 1)) {
        mind.attack = true;
        mind.enemy = attacker;
      }
    } else if (
      Math.fround(monster.life) < Math.trunc(Math.fround(monster.maxLife)) >> 1 &&
      monsterAttribute(monster) !== 2
    ) {
      mind.emotion = 2;
      mind.count = 2;
    }
  }
}
