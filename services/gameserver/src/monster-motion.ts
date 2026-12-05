import { MonsterPathPool, type MonsterPathRequest } from "./monster-path-pool.ts";
import { monsterDirections, type PathCell } from "./monster-path.ts";
import type { Monster } from "./monsters.ts";
import type { SimulationSettings } from "./config/simulation.ts";
interface PathExecutor {
  readonly failed: boolean;
  submit(request: MonsterPathRequest): Promise<readonly PathCell[] | null>;
  close(): Promise<void>;
}
interface State {
  readonly monster: Monster;
  readonly homeX: number;
  readonly homeY: number;
  due: number;
  pending: object | null;
  route: readonly PathCell[] | null;
  index: number;
  stepAt: number;
}
/** One owner mutates actor state. Workers receive only terrain/stand snapshots. */
export class MonsterMotion {
  private readonly states = new Map<number, State>();
  private readonly actionTimes = new WeakMap<Monster, number>();
  private pool: PathExecutor | undefined;
  private cursor = 0;
  private closed = false;
  private readonly terrain: ReadonlyMap<number, Buffer>;
  private readonly settings: SimulationSettings;
  private readonly clock: () => number;
  private readonly random: () => number;
  private readonly moved: (monster: Monster, target: PathCell, direction: number) => void;
  private readonly createPool: () => PathExecutor;
  constructor(
    terrain: ReadonlyMap<number, Buffer>,
    settings: SimulationSettings,
    clock: () => number,
    random: () => number,
    moved: (monster: Monster, target: PathCell, direction: number) => void,
    createPool: () => PathExecutor = () => new MonsterPathPool(terrain, settings.workers, settings.queueLimit),
  ) {
    this.terrain = terrain;
    this.settings = settings;
    this.clock = clock;
    this.random = random;
    this.moved = moved;
    this.createPool = createPool;
  }
  private roll(size: number) {
    const value = this.random();
    if (!Number.isFinite(value) || value < 0 || value >= 1) throw Error("Invalid AI random source");
    return Math.floor(value * size);
  }
  private occupied(map: number, except: State) {
    const cells = new Set<number>();
    for (const state of this.states.values())
      if (state !== except && state.monster.life > 0 && state.monster.map === map) {
        const end = state.route?.at(-1) ?? state.monster;
        cells.add(end.x + end.y * 256);
      }
    return cells;
  }
  target(monster: Monster): PathCell | undefined {
    const state = this.states.get(monster.id);
    return state?.monster === monster ? state.route?.at(-1) : undefined;
  }
  /** gObjMonsterRegen resets action state and sets NextActionTime=5000. */
  respawn(previous: Monster, monster: Monster) {
    this.states.delete(monster.id);
    this.actionTimes.set(monster, this.actionTimes.get(previous) ?? 0);
    this.actionTimes.delete(previous);
    if (this.closed || !this.settings.enabled) return;
    this.states.set(monster.id, {
      monster,
      homeX: monster.x,
      homeY: monster.y,
      due: (this.actionTimes.get(monster) ?? 0) + 5000,
      pending: null,
      route: null,
      index: 0,
      stepAt: this.clock(),
    });
  }
  tick(monsters: ReadonlyMap<number, Monster>) {
    if (this.closed || !this.settings.enabled) return;
    if (this.pool?.failed) throw Error("Monster path worker failed");
    const now = this.clock();
    for (const [id, state] of this.states)
      if (monsters.get(id) !== state.monster || state.monster.life <= 0) this.states.delete(id);
    for (const monster of monsters.values())
      if (monster.life > 0 && !this.states.has(monster.id))
        this.states.set(monster.id, {
          monster,
          homeX: monster.x,
          homeY: monster.y,
          due: now,
          pending: null,
          route: null,
          index: 0,
          stepAt: now,
        });
    for (const state of this.states.values()) {
      if (!state.route) continue;
      const current = state.route[state.index]!,
        next = state.route[state.index + 1],
        m = state.monster;
      if (current.x !== m.x || current.y !== m.y) {
        state.route = null;
        continue;
      }
      if (!next) {
        state.route = null;
        continue;
      }
      const direction = monsterDirections.findIndex(([dx, dy]) => m.x + dx === next.x && m.y + dy === next.y),
        duration = direction % 2 === 0 ? 520 : 400;
      // Active user.cpp MoveMonsterProc forces normal monsters to 400/520ms.
      // Its elapsed comparison is strict >, one step per tick, with no catch-up burst.
      if (now - state.stepAt <= duration) continue;
      m.x = next.x;
      m.y = next.y;
      m.direction = direction;
      state.index++;
      state.stepAt = now;
      if (state.index + 1 === state.route.length) state.route = null;
    }
    const states = [...this.states.values()];
    for (let n = 0; n < Math.min(states.length, this.settings.decisionsPerTick); n++) {
      const state = states[this.cursor++ % states.length]!,
        m = state.monster;
      if (
        state.pending ||
        state.route ||
        now < state.due ||
        m.attributes.attribute === 0 ||
        m.attributes.attribute === 100 ||
        (m.definition >= 100 && m.definition <= 110)
      )
        continue;
      this.actionTimes.set(m, now);
      state.due = now + 500;
      if (this.roll(2) === 0 || m.attributes.moveRange === 0 || m.spawn.distance < 1) continue;
      state.due = now + 1000;
      const occupied = this.occupied(m.map, state),
        terrain = this.terrain.get(m.map);
      if (!terrain) continue;
      for (let attempt = 0; attempt < 10; attempt++) {
        const x = (m.x - m.attributes.moveRange + this.roll(2 * m.attributes.moveRange + 1)) & 255,
          y = (m.y - m.attributes.moveRange + this.roll(2 * m.attributes.moveRange + 1)) & 255;
        if (
          Math.floor(Math.hypot(x - state.homeX, y - state.homeY)) > m.spawn.distance ||
          (terrain[x + y * 256]! & 15) !== 0 ||
          occupied.has(x + y * 256)
        )
          continue;
        state.due = now + 500;
        const token = {},
          sx = m.x,
          sy = m.y;
        state.pending = token;
        this.pool ??= this.createPool();
        void this.pool.submit({ map: m.map, sx, sy, tx: x, ty: y, occupied: [...occupied] }).then((path) => {
          if (this.closed || this.states.get(m.id) !== state || state.pending !== token) return;
          state.pending = null;
          if (
            monsters.get(m.id) !== m ||
            m.life <= 0 ||
            m.x !== sx ||
            m.y !== sy ||
            state.route ||
            !path ||
            path.length < 2 ||
            path.length > 14
          )
            return;
          const reserved = this.occupied(m.map, state);
          if (path[0]?.x !== sx || path[0]?.y !== sy) return;
          for (let i = 0; i < path.length; i++) {
            const p = path[i]!;
            if (!Number.isInteger(p.x) || !Number.isInteger(p.y) || p.x < 0 || p.x > 255 || p.y < 0 || p.y > 255)
              return;
            if (i > 0) {
              const previous = path[i - 1]!;
              if (
                Math.max(Math.abs(p.x - previous.x), Math.abs(p.y - previous.y)) !== 1 ||
                terrain[p.x + p.y * 256]! > 1 ||
                reserved.has(p.x + p.y * 256)
              )
                return;
            }
          }
          state.route = path.map((p) => Object.freeze({ x: p.x, y: p.y }));
          state.index = 0;
          state.stepAt = this.clock();
          const end = state.route.at(-1)!,
            previous = state.route.at(-2)!;
          const direction = monsterDirections.findIndex(
            ([dx, dy]) => previous.x + dx === end.x && previous.y + dy === end.y,
          );
          m.direction = direction;
          this.moved(m, end, direction);
        });
        break;
      }
    }
    if (states.length) this.cursor %= states.length;
  }
  async close() {
    this.closed = true;
    this.states.clear();
    await this.pool?.close();
  }
}
