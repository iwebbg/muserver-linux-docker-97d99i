import { monsterMoveDuration } from "./monster-cold.ts";
import { monsterBackSpring } from "./monster-knockback.ts";
import { MonsterMessages } from "./monster-messages.ts";
import { attackedMonster, monsterAttackedWall } from "./monster-attacked.ts";
import {
  MonsterPerception,
  monsterSees,
  monsterMind,
  monsterAttribute,
  decideMonster,
  type MonsterMind,
} from "./monster-ai.ts";
import type { Actor } from "./world.ts";
import { monsterLineClear } from "./monster-ai.ts";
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
  mind: MonsterMind;
  pursuit: Actor | null;
  goal: PathCell;
  stand: PathCell | null;
  pushed?: boolean; // Displacement since the last accepted path step.
  forcedStand?: boolean; // Source TX/TY explicitly set by the position11 correction.
}
/** One owner mutates actor state. Workers receive only terrain/stand snapshots. */
export class MonsterMotion {
  private readonly messages = new MonsterMessages();
  private readonly states = new Map<number, State>();
  private readonly perception = new MonsterPerception();
  private readonly actors: ReadonlyMap<number, Actor>;
  private readonly playerStand: (map: number) => readonly number[];
  private readonly cold: (monster: Monster) => boolean;
  private readonly held: (monster: Monster) => boolean;
  private readonly died: (monster: Monster, attacker: Actor) => void;
  private readonly attack: (monster: Monster, target: Actor) => void;
  private readonly positioned: (monster: Monster) => void;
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
    actors: ReadonlyMap<number, Actor> = new Map(),
    playerStand: (map: number) => readonly number[] = () => [],
    positioned: (monster: Monster) => void = () => {},
    attack: (monster: Monster, target: Actor) => void = () => {},
    died: (monster: Monster, attacker: Actor) => void = () => {},
    cold: (monster: Monster) => boolean = () => false,
    held: (monster: Monster) => boolean = () => false,
  ) {
    this.cold = cold;
    this.held = held;
    this.attack = attack;
    this.died = died;
    this.positioned = positioned;
    this.actors = actors;
    this.playerStand = playerStand;
    this.terrain = terrain;
    this.settings = settings;
    this.clock = clock;
    this.random = random;
    this.moved = moved;
    this.createPool = createPool;
  }
  stagger(monster: Monster) {
    if (this.closed || !this.settings.enabled || monster.life <= 0) return;
    this.messages.add(monster, this.clock());
  }
  attacked(monster: Monster, attacker: Actor) {
    if (
      this.closed ||
      !this.settings.enabled ||
      monster.life <= 0 ||
      monsterAttribute(monster) === 100 ||
      (monster.definition >= 100 && monster.definition <= 110)
    )
      return;
    this.messages.attacked(monster, attacker, this.clock());
  }
  knockback(monster: Monster, attacker: Actor) {
    if (
      this.closed ||
      !this.settings.enabled ||
      monster.life <= 0 ||
      monsterAttribute(monster) === 100 ||
      (monster.definition >= 100 && monster.definition <= 110)
    )
      return false;
    return this.messages.knockback(monster, attacker, this.clock());
  }
  death(monster: Monster, attacker: Actor, now = this.clock()) {
    return !this.closed && this.messages.died(monster, attacker, now);
  }
  private roll(size: number) {
    const value = this.random();
    if (!Number.isFinite(value) || value < 0 || value >= 1) throw Error("Invalid AI random source");
    return Math.floor(value * 32768) % size;
  }
  private occupied(map: number, except: State) {
    const cells = new Set<number>(this.playerStand(map));
    for (const state of this.states.values())
      if (state !== except && state.monster.life > 0 && state.monster.map === map) {
        const end = state.forcedStand ? state.stand! : (state.route?.at(-1) ?? state.monster);
        cells.add(end.x + end.y * 256);
      }
    return cells;
  }
  target(monster: Monster): PathCell | undefined {
    const state = this.states.get(monster.id);
    return state?.monster === monster
      ? state.forcedStand
        ? (state.stand ?? undefined)
        : state.route?.at(-1)
      : undefined;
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
      mind: monsterMind(),
      pursuit: null,
      goal: { x: monster.x, y: monster.y },
      stand: null,
    });
  }
  dispatchDeaths(monsters: ReadonlyMap<number, Monster>) {
    if (this.closed) return;
    // Corpses have no path state. Drain their shared queue even with roaming off,
    // before respawn replaces the authoritative monster identity.
    for (const monster of monsters.values())
      if (monster.life <= 0)
        this.messages.drain(monster, this.clock(), (message) => {
          if (message.code === 1) this.died(monster, message.attacker);
        });
  }
  tick(monsters: ReadonlyMap<number, Monster>) {
    if (this.closed) return;
    this.dispatchDeaths(monsters);
    if (!this.settings.enabled) return;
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
          mind: monsterMind(),
          pursuit: null,
          goal: { x: monster.x, y: monster.y },
          stand: null,
        });
    // One stand layer per map/tick, updated by accepted message2 displacements.
    // Avoid a full monster scan for every queued attacked message.
    const stands = new Map<number, Set<number>>();
    for (const state of this.states.values()) {
      const map = state.monster.map;
      let layer = stands.get(map);
      if (!layer) {
        layer = new Set(this.playerStand(map));
        stands.set(map, layer);
      }
      if (state.stand) layer.add(state.stand.x + state.stand.y * 256);
    }
    for (const state of this.states.values()) {
      this.messages.drain(state.monster, now, (message) => {
        if (message.code === 4) {
          state.mind.emotion = 3;
          state.mind.count = 1;
          return;
        }
        if (message.code === 1) return;
        const attacker = message.attacker,
          m = state.monster,
          terrain = this.terrain.get(m.map);
        if (
          !terrain ||
          this.actors.get(attacker.id) !== attacker ||
          attacker.hero.Life <= 0 ||
          attacker.hero.MapNumber !== m.map
        )
          return;
        // Source monsters reserve stand tiles only after accepted paths.
        const occupied = stands.get(m.map)!;
        if (message.code === 2) {
          // MonsterStateProc case2 tests the attacker's map; ordinary owner
          // identity/same-map/live checks above fence stale or reused sessions.
          if (attacker.hero.MapNumber >= 11 && attacker.hero.MapNumber <= 16) return;
          const to = monsterBackSpring(
            m,
            attacker.hero.MapDir,
            (x, y) => terrain[x + y * 256]! | (occupied.has(x + y * 256) ? 2 : 0),
            (size) => this.roll(size),
          );
          if (!to) return;
          if (state.stand) occupied.delete(state.stand.x + state.stand.y * 256);
          occupied.add(to.x + to.y * 256);
          state.stand = to;
          state.forcedStand = true;
          state.pushed = !!state.route;
          state.pending = null; // Fence the old worker token, including an out-and-back origin change.
          m.x = to.x;
          m.y = to.y;
          // Source RecvPositionSetProc broadcasts11, preserves monster direction
          // and PathCount/PathTime; pending paths still face origin validation.
          this.positioned(m);
          return;
        }
        attackedMonster(
          m,
          state.mind,
          attacker,
          !!state.route,
          (x, y) => terrain[x + y * 256] ?? 4,
          (target) => monsterAttackedWall(terrain, m, { x: target.hero.MapPosX, y: target.hero.MapPosY }, occupied),
          (size) => this.roll(size),
        );
      });
      // Skill 51 (m_SkillHarden): the path is dropped, the position resent, and nothing moves while held.
      if (this.held(state.monster)) {
        if (state.route) {
          this.positioned(state.monster);
          state.route = null;
          state.pursuit = null;
          state.pushed = false;
        }
        state.pending = null;
        continue;
      }
      const enemy = state.mind.enemy;
      if (
        enemy &&
        (this.actors.get(enemy.id) !== enemy ||
          enemy.hero.Life <= 0 ||
          enemy.hero.CtlCode & 8 ||
          !monsterSees(state.monster, enemy))
      ) {
        state.mind = monsterMind();
        state.pending = null;
        if (state.pursuit) {
          if (state.route) this.positioned(state.monster);
          state.route = null;
          state.pursuit = null;
        }
      }
      if (!state.route) {
        state.pushed = false;
        continue;
      }
      const current = state.route[state.index]!,
        next = state.route[state.index + 1],
        m = state.monster;
      if (!state.pushed && (current.x !== m.x || current.y !== m.y)) {
        state.route = null;
        continue;
      }
      if (!next) {
        state.route = null;
        continue;
      }
      // Source MoveMonsterProc uses stored PathDir/absolute PathX,Y even after
      // a push; do not infer a different speed/direction from displaced XY.
      const direction = monsterDirections.findIndex(
          ([dx, dy]) => current.x + dx === next.x && current.y + dy === next.y,
        ),
        duration = monsterMoveDuration(direction, this.cold(m));
      // Active MoveMonsterProc forces400ms plus DelayLevel300 before diagonals.
      // Its elapsed comparison is strict >, one step per tick, with no catch-up burst.
      if (now - state.stepAt <= duration) continue;
      m.x = next.x;
      m.y = next.y;
      m.direction = direction;
      state.pushed = false;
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
        now < state.due + (this.cold(m) ? 800 : 0) ||
        monsterAttribute(m) === 0 ||
        monsterAttribute(m) === 100 ||
        (m.definition >= 100 && m.definition <= 110)
      )
        continue;
      this.actionTimes.set(m, now);
      const occupied = this.occupied(m.map, state),
        terrain = this.terrain.get(m.map);
      if (!terrain) continue;
      const attr = (x: number, y: number) =>
        x < 0 || y < 0 || x > 255 || y > 255 ? 4 : terrain[x + y * 256]! | (occupied.has(x + y * 256) ? 2 : 0);
      const decision = decideMonster(
        m,
        state.mind,
        this.perception.refresh(m, this.actors),
        { x: state.homeX, y: state.homeY },
        attr,
        (to) => monsterLineClear(terrain, m, to),
        (size) => this.roll(size),
        state.goal,
      );
      state.due = now + state.mind.delay;
      if (decision.direction !== undefined) m.direction = decision.direction;
      if (decision.ready) {
        this.attack(m, decision.ready);
        state.mind.attack = false;
      }
      const destination = decision.destination;
      if (!destination || this.held(m)) continue;
      state.goal = destination;
      if (destination.x < 0 || destination.y < 0 || destination.x > 255 || destination.y > 255) continue;
      const x = destination.x,
        y = destination.y,
        enemy = state.mind.enemy;
      const targetX = enemy?.hero.MapPosX,
        targetY = enemy?.hero.MapPosY;
      {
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
          if (state.mind.enemy !== enemy) return;
          if (
            enemy &&
            (this.actors.get(enemy.id) !== enemy ||
              enemy.hero.Life <= 0 ||
              enemy.hero.CtlCode & 8 ||
              !monsterSees(m, enemy) ||
              enemy.hero.MapPosX !== targetX ||
              enemy.hero.MapPosY !== targetY)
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
          state.pushed = false;
          state.forcedStand = false;
          state.pursuit = enemy;
          state.stand = path.at(-1)!;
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
