import type { Actor } from "./world.ts";
import type { Monster } from "./monsters.ts";
import { monsterDirections, type PathCell } from "./monster-path.ts";
// UserViewport InitFrustrum after its source float32 45-degree rotation. The
// source-body test derives these vertices using AngleMatrix/VectorRotate.
const short = (value: number) => (value << 16) >> 16;
export const monsterAttribute = (m: Monster) => short(m.attributes.attribute);
const frustum = [
  [-16, 0],
  [0, 16],
  [9, -1],
  [1, -9],
] as const;
export function sourceViewport(x: number, y: number) {
  if (Math.abs(x) > 15 || Math.abs(y) > 15) return false;
  for (let i = 0, j = 3; i < 4; j = i++) {
    const a = frustum[i]!,
      b = frustum[j]!;
    if ((a[0] - x) * (b[1] - y) - (b[0] - x) * (a[1] - y) < 0) return false;
  }
  return true;
}
export function monsterSees(monster: Monster, actor: Actor) {
  return (
    monster.map === actor.hero.MapNumber &&
    sourceViewport(actor.hero.MapPosX - monster.x, actor.hero.MapPosY - monster.y)
  );
}
export function monsterDirection(dx: number, dy: number) {
  return Math.max(
    0,
    monsterDirections.findIndex(([x, y]) => x === Math.sign(dx) && y === Math.sign(dy)),
  );
}
/** MapClass CheckWall raster checks bit4 only, including both endpoints. */
export function monsterLineClear(terrain: Buffer, from: PathCell, to: PathCell) {
  if (
    [from, to].some(
      (p) => !Number.isInteger(p.x) || !Number.isInteger(p.y) || p.x < 0 || p.y < 0 || p.x > 255 || p.y > 255,
    )
  )
    return false;
  let index = from.x + from.y * 256;
  const px = Math.abs(to.x - from.x),
    py = Math.abs(to.y - from.y),
    nx = to.x < from.x ? -1 : 1,
    ny = to.y < from.y ? -256 : 256;
  const length = Math.max(px, py),
    minor = Math.min(px, py),
    d1 = px > py ? ny : nx,
    d2 = px > py ? nx : ny;
  let error = 0;
  for (let count = 0; count <= length; count++) {
    if (terrain[index]! & 4) return false;
    error += minor;
    if (error > Math.trunc(length / 2)) {
      index += d1;
      error -= length;
    }
    index += d2;
  }
  return true;
}
/** Stable20-row source viewport: departed selections free slots, ascending
 * actor IDs fill blanks. A new selection cannot inherit an old target slot. */
export class MonsterPerception {
  private readonly views = new WeakMap<Monster, (Actor | undefined)[]>();
  refresh(monster: Monster, actors: ReadonlyMap<number, Actor>) {
    let rows = this.views.get(monster);
    if (!rows) {
      rows = Array(20).fill(undefined);
      this.views.set(monster, rows);
    }
    for (let i = 0; i < rows.length; i++)
      if (rows[i] && (actors.get(rows[i]!.id) !== rows[i] || !monsterSees(monster, rows[i]!))) rows[i] = undefined;
    for (const actor of [...actors.values()].sort((a, b) => a.id - b.id)) {
      if (!monsterSees(monster, actor) || rows.includes(actor)) continue;
      const slot = rows.indexOf(undefined);
      if (slot < 0) break;
      rows[slot] = actor;
    }
    return rows.filter((a): a is Actor => a !== undefined);
  }
}
export function nearestMonsterEnemy(monster: Monster, view: readonly Actor[]) {
  let nearest: Actor | null = null,
    distance = short(monster.attributes.viewRange);
  for (const actor of view) {
    if (actor.hero.Life <= 0 || actor.hero.CtlCode & 8) continue;
    const d = Math.floor(Math.hypot(monster.x - actor.hero.MapPosX, monster.y - actor.hero.MapPosY));
    if (d < distance) {
      nearest = actor;
      distance = d;
    }
  }
  return nearest;
}
export const monsterAttackRange = (m: Monster) =>
  short(m.attributes.attackRange) + (short(m.attributes.attackType) >= 100 ? 2 : 0);
/** Ordinary gObjMonsterGetTargetPos. Exactly seven fallback neighbors; chase
 * bypasses the spawn leash. moveRange0 alone does not prevent pursuit. */
export function monsterChasePosition(
  monster: Monster,
  enemy: Actor,
  attr: (x: number, y: number) => number,
  moveCheck: (x: number, y: number) => boolean = () => true,
): PathCell | null {
  const tx = enemy.hero.MapPosX,
    ty = enemy.hero.MapPosY,
    range = monsterAttackRange(monster);
  const x = tx - Math.sign(tx - monster.x) * range,
    y = ty - Math.sign(ty - monster.y) * range;
  if (!(attr(x, y) & 14)) return attr(x, y) & 15 || !moveCheck(tx, ty) ? null : { x, y };
  const direction = monsterDirection(tx - x, ty - y);
  for (let i = 0; i < 7; i++) {
    const [dx, dy] = monsterDirections[(direction + i) % 8]!,
      nx = tx + dx,
      ny = ty + dy;
    if (!(attr(nx, ny) & 15) && moveCheck(nx, ny)) return { x: nx, y: ny };
  }
  return null;
}
export interface MonsterMind {
  enemy: Actor | null;
  emotion: 0 | 1 | 2 | 3;
  attack?: boolean;
  count: number;
  delay: number;
}
export const monsterMind = (): MonsterMind => ({ enemy: null, emotion: 0, count: 0, delay: 500 });
export interface MonsterDecision {
  destination?: PathCell;
  ready?: Actor;
  direction?: number;
}
/** Normal BaseAct branches0/1/3. Readiness is an intent; the owner optionally
 * queues the ordinary durable monster-combat path on the target session. */
export function decideMonster(
  monster: Monster,
  mind: MonsterMind,
  view: readonly Actor[],
  home: PathCell,
  attr: (x: number, y: number) => number,
  wall: (to: PathCell) => boolean,
  roll: (size: number) => number,
  goal: PathCell = monster,
): MonsterDecision {
  if (!mind.enemy) mind.emotion = 0;
  const roam = () => {
    const range = short(monster.attributes.moveRange);
    mind.delay = 1000;
    for (let n = 0; n < 10; n++) {
      const x = (monster.x - range + roll(Math.abs(2 * range + 1))) & 255,
        y = (monster.y - range + roll(Math.abs(2 * range + 1))) & 255;
      if (
        (mind.emotion === 1 ||
          (monster.spawn.distance >= 1 && Math.floor(Math.hypot(x - home.x, y - home.y)) <= monster.spawn.distance)) &&
        !(attr(x, y) & 15)
      ) {
        mind.delay = 500;
        mind.enemy = null;
        mind.attack = false;
        mind.emotion = 0;
        return { x, y };
      }
    }
  };
  if (mind.emotion === 0) {
    if (mind.attack) {
      mind.attack = false;
      mind.enemy = null;
      mind.delay = 500;
    }
    let destination: PathCell | undefined;
    if (roll(2) === 0) mind.delay = 500;
    else if (short(monster.attributes.moveRange) > 0) destination = roam();
    mind.enemy = nearestMonsterEnemy(monster, view);
    if (mind.enemy) {
      mind.emotion = 1;
      mind.count = 30;
    }
    return { destination };
  }
  if (mind.emotion === 2) {
    if (mind.count > 0) mind.count--;
    else mind.emotion = 0;
    mind.delay = 800;
    const direction = monsterDirection(mind.enemy!.hero.MapPosX - monster.x, mind.enemy!.hero.MapPosY - monster.y),
      [dx, dy] = monsterDirections[direction]!;
    return { destination: { x: short(goal.x - dx * 3), y: short(goal.y - dy * 3) } };
  }
  if (mind.emotion === 3) {
    if (mind.count > 0) mind.count--;
    else mind.emotion = 0;
    mind.delay = 400;
    mind.attack = false;
    return {};
  }
  if (mind.count > 0) mind.count--;
  else mind.emotion = 0;
  const enemy = mind.enemy!;
  const target = { x: enemy.hero.MapPosX, y: enemy.hero.MapPosY };
  const direction = monsterDirection(target.x - monster.x, target.y - monster.y);
  if (Math.floor(Math.hypot(target.x - monster.x, target.y - monster.y)) <= monsterAttackRange(monster)) {
    if (!wall(target)) return {};
    mind.delay = monster.attributes.attackSpeed;
    if (attr(target.x, target.y) & 1) {
      mind.enemy = null;
      mind.emotion = 1;
      mind.count = 30;
      return { direction };
    }
    mind.attack = true;
    return { ready: enemy, direction };
  }
  const destination = monsterChasePosition(
    monster,
    enemy,
    attr,
    (x, y) =>
      mind.emotion === 1 ||
      (monster.spawn.distance >= 1 && Math.floor(Math.hypot(x - home.x, y - home.y)) <= monster.spawn.distance),
  );
  if (destination && wall(destination)) {
    mind.delay = 400;
    return { destination, direction };
  }
  const fallback = roam();
  if (destination) {
    mind.emotion = 3;
    mind.count = 10;
  }
  return { destination: fallback };
}
