import { generatedItem, type GeneratedItemRequest } from "./items/generated.ts";
import type { World, Actor } from "./world.ts";
import { sourceViewport } from "./monster-ai.ts";
export interface GroundItem {
  readonly key: string;
  readonly map: number;
  readonly slot: number;
  readonly x: number;
  readonly y: number;
  readonly item: string;
  readonly money?: number;
  readonly expiresAt: number;
}
export function validateGround(value: any): GroundItem {
  if (
    !value ||
    typeof value.key !== "string" ||
    !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(value.key) ||
    !Number.isInteger(value.map) ||
    value.map < 0 ||
    value.map > 16 ||
    !Number.isInteger(value.slot) ||
    value.slot < 0 ||
    value.slot >= 300 ||
    ![value.x, value.y].every((n) => Number.isInteger(n) && n >= 0 && n <= 255) ||
    typeof value.item !== "string" ||
    !/^[a-f0-9]{20}$/.test(value.item) ||
    !Number.isSafeInteger(value.expiresAt) ||
    value.expiresAt < 0
  )
    throw Error("Invalid ground snapshot");
  const b = Buffer.from(value.item, "hex"),
    definition = b[0]! | ((b[7]! & 128) << 1);
  if (
    definition === 511 ||
    definition === 255 ||
    (definition === 463
      ? value.item !== "cf000000000000800000" ||
        !Number.isInteger(value.money) ||
        value.money < 1 ||
        value.money > 2147483647
      : value.money !== undefined)
  )
    throw Error("Unsupported ground definition");
  return Object.freeze({
    key: value.key,
    map: value.map,
    slot: value.slot,
    x: value.x,
    y: value.y,
    item: value.item,
    ...(value.money === undefined ? {} : { money: value.money }),
    expiresAt: value.expiresAt,
  });
}
export function groundSpawn(items: readonly GroundItem[], fresh?: string | ReadonlySet<string>) {
  const p = Buffer.alloc(5 + items.reduce((n, g) => n + (g.money === undefined ? 8 : 9), 0));
  p[0] = 0xc2;
  p.writeUInt16BE(p.length, 1);
  p[3] = 0x20;
  p[4] = items.length;
  let at = 5;
  for (const g of items) {
    const b = Buffer.from(g.item, "hex"),
      isFresh = typeof fresh === "string" ? g.key === fresh : fresh?.has(g.key);
    p.writeUInt16BE(g.slot | (isFresh ? 32768 : 0), at);
    p[at + 2] = g.x;
    p[at + 3] = g.y;
    if (g.money !== undefined) {
      p.set([0xcf, (g.money >>> 16) & 255, (g.money >>> 8) & 255, 128, g.money & 255], at + 4);
      at += 9;
    } else {
      p.set([b[0]!, b[1]!, b[2]!, b[7]!], at + 4);
      at += 8;
    }
  }
  return p;
}
export function groundRemoval(slots: readonly number[]) {
  const p = Buffer.alloc(5 + slots.length * 2);
  p[0] = 0xc2;
  p.writeUInt16BE(p.length, 1);
  p[3] = 0x21;
  p[4] = slots.length;
  slots.forEach((s, i) => p.writeUInt16BE(s, 5 + i * 2));
  return p;
}
export const dropResult = (slot: number, ok = false) => Buffer.from([0xc1, 5, 0x23, ok ? 1 : 0, slot]);
export const pickupRefused = () => Buffer.from([0xc1, 4, 0x22, 255]);
export function pickupResult(slot: number, item: string) {
  const b = Buffer.from(item, "hex");
  return Buffer.from([0xc1, 8, 0x22, slot, b[0]!, b[1]!, b[2]!, b[7]!]);
}
export class GroundWorld {
  private readonly world: World;
  private readonly clock: () => number;
  private readonly maps = new Map<number, Map<number, GroundItem>>();
  private readonly rewards = new Map<number, { generation: number; signature: string; body: any; result?: any }>();
  private readonly views = new WeakMap<Actor, Map<number, string>>();
  private post: ((path: string, input: unknown) => Promise<any>) | undefined;
  private owner = "";
  private offset = 0;
  private expiryAt = -Infinity;
  private ready = false;
  private closed = false;
  private expiring = false;
  private pending = 0;
  private tail: Promise<void> = Promise.resolve();
  revision = 0;
  constructor(world: World, clock: () => number) {
    this.world = world;
    this.clock = clock;
  }
  async start(post: (path: string, input: unknown) => Promise<any>, owner: string) {
    if (this.post) throw Error("Ground owner already started");
    this.post = post;
    this.owner = owner;
    this.install(await post("ground-claim", { owner }));
  }
  async reconcile() {
    try {
      this.install(await this.post!("ground-snapshot", { owner: this.owner }));
      this.refresh(this.world.actors);
    } catch (error) {
      this.ready = false;
      for (const a of this.world.actors.values()) a.disconnect();
      throw error;
    }
  }
  private install(result: any) {
    if (
      !result ||
      !Array.isArray(result.items) ||
      result.items.length > 5100 ||
      !Number.isInteger(result.revision) ||
      result.revision < 0 ||
      !Number.isFinite(result.now)
    )
      throw Error("Invalid ground claim");
    this.revision = result.revision;
    this.offset = this.clock() - result.now;
    this.maps.clear();
    for (const value of result.items) {
      const item = validateGround(value),
        rows = this.maps.get(item.map) ?? new Map<number, GroundItem>();
      if (
        !this.world.itemDefinition(Buffer.from(item.item, "hex")[0]! | ((Buffer.from(item.item, "hex")[7]! & 128) << 1))
      )
        throw Error("Unknown restored ground definition");
      if (rows.has(item.slot)) throw Error("Duplicate ground slot");
      rows.set(item.slot, item);
      this.maps.set(item.map, rows);
    }
    this.ready = true;
  }
  /** Future kill producers use this private owner operation; no socket packet
   * can mint currency. Frozen generation/UUID also cover ambiguous replies. */
  awardZen(input: ZenReward) {
    return this.award(input, false);
  }
  awardItems(input: ItemReward) {
    return this.award(input, true);
  }
  private award(input: ItemReward, mixed: boolean) {
    const valid = (n: number, max: number) => Number.isInteger(n) && n >= 0 && n <= max;
    if (
      !input ||
      !valid(input.source, 4799) ||
      !valid(input.generation, 2147483647) ||
      input.generation < 1 ||
      typeof input.request !== "string" ||
      !/^([a-f0-9]{8})-([a-f0-9]{4})-([a-f0-9]{4})-([a-f0-9]{4})-([a-f0-9]{12})$/.test(input.request) ||
      !Array.isArray(input.drops) ||
      input.drops.length > 16 ||
      input.drops.some(
        (d) =>
          !d ||
          !valid(d.map, 16) ||
          !valid(d.x, 255) ||
          !valid(d.y, 255) ||
          !("money" in d
            ? valid(d.money, 2147483647) && d.money >= 1 && !("item" in d) && !("looter" in d)
            : mixed && this.validGeneratedDrop(d)),
      )
    )
      return Promise.reject(Error("Invalid world reward input"));
    const copy = {
        source: input.source,
        generation: input.generation,
        request: input.request,
        drops: input.drops.map((d) =>
          "money" in d
            ? { map: d.map, x: d.x, y: d.y, money: d.money }
            : {
                map: d.map,
                x: d.x,
                y: d.y,
                item: {
                  definition: d.item.definition,
                  level: d.item.level,
                  durability: d.item.durability,
                  skill: d.item.skill,
                  luck: d.item.luck,
                  option: d.item.option,
                  excellent: d.item.excellent,
                },
                looter: d.looter ? { account: d.looter.account, name: d.looter.name } : null,
              },
        ),
      },
      signature = JSON.stringify(copy);
    return this.run(async () => {
      let pending = this.rewards.get(copy.source);
      if (
        pending &&
        (copy.generation < pending.generation ||
          (copy.generation === pending.generation && signature !== pending.signature))
      )
        throw Error("Stale world reward");
      if (!pending || copy.generation > pending.generation) {
        pending = {
          generation: copy.generation,
          signature,
          body: {
            owner: this.owner,
            ...copy,
            revision: this.revision,
            drops: copy.drops.map((d: any) => ({ ...d, allowed: this.world.valid(d.map, d.x, d.y) })),
          },
        };
        this.rewards.set(copy.source, pending);
      }
      if (pending.result) return pending.result;
      try {
        let reply;
        for (let attempt = 0; attempt < 2; attempt++)
          try {
            reply = await this.post!(mixed ? "ground-award-items" : "ground-award-zen", pending.body);
            break;
          } catch (error) {
            if (attempt === 1) throw error;
          }
        if (
          !reply ||
          !Array.isArray(reply.results) ||
          reply.results.length !== copy.drops.length ||
          !Number.isInteger(reply.revision)
        )
          throw Error("Invalid world reward reply");
        const rows = reply.results
          .map((g: any, i: number) => {
            if (g === null) return null;
            const item = validateGround(g),
              d = copy.drops[i];
            if (
              !d ||
              ("money" in d ? item.money !== d.money : !this.validGeneratedReply(item, d.item!)) ||
              item.map !== d.map ||
              item.x !== d.x ||
              item.y !== d.y ||
              !pending!.body.drops[i].allowed
            )
              throw Error("Invalid awarded ground reward");
            return item;
          })
          .filter((g: any) => g !== null) as GroundItem[];
        const keys = new Set<string>(),
          slots = new Set<string>(),
          serials = new Set<number>();
        for (const row of rows) {
          const slot = `${row.map}:${row.slot}`,
            serial = Buffer.from(row.item, "hex").readUInt32BE(3);
          if (keys.has(row.key) || slots.has(slot) || (serial > 0 && serials.has(serial)))
            throw Error("Duplicate awarded ground identity");
          keys.add(row.key);
          slots.add(slot);
          if (serial > 0) serials.add(serial);
        }
        if (reply.revision !== pending.body.revision + (rows.length ? 1 : 0)) throw Error("Invalid reward revision");
        if (this.revision === pending.body.revision) {
          for (const g of rows) {
            if (this.get(g.map, g.slot)) throw Error("Occupied awarded slot");
            const map = this.maps.get(g.map) ?? new Map<number, GroundItem>();
            map.set(g.slot, g);
            this.maps.set(g.map, map);
          }
          this.revision = reply.revision;
          this.refresh(this.world.actors, new Set(rows.map((g) => g.key)));
        } else if (this.revision < reply.revision) throw Error("Unreconciled world reward");
        pending.result = reply;
        return reply;
      } catch (error) {
        await this.reconcile();
        throw error;
      }
    });
  }
  private validGeneratedDrop(drop: ItemRewardDrop) {
    if (!drop.item || !Object.hasOwn(drop, "looter")) return false;
    if (
      drop.looter !== null &&
      (!drop.looter ||
        typeof drop.looter.account !== "string" ||
        typeof drop.looter.name !== "string" ||
        !/^[\x21-\x7e]{1,10}$/.test(drop.looter.account) ||
        !/^[\x21-\x7e]{4,10}$/.test(drop.looter.name))
    )
      return false;
    const metadata = this.world.itemDefinition(drop.item.definition);
    if (!metadata || [389, 435, 471, 472, 473, 474].includes(metadata.id)) return false;
    try {
      generatedItem(metadata, drop.item, metadata.serial ? 1 : 0);
      return true;
    } catch {
      return false;
    }
  }
  private validGeneratedReply(row: GroundItem, request: GeneratedItemRequest) {
    const metadata = this.world.itemDefinition(request.definition);
    if (!metadata || row.money !== undefined) return false;
    try {
      const item = Buffer.from(row.item, "hex");
      return generatedItem(metadata, request, item.readUInt32BE(3)).equals(item);
    } catch {
      return false;
    }
  }
  hasSpace(map: number) {
    return (this.maps.get(map)?.size ?? 0) < 300;
  }
  get available() {
    return this.ready && !this.closed;
  }
  get(map: number, slot: number) {
    return this.maps.get(map)?.get(slot);
  }
  run<T>(task: () => Promise<T>): Promise<T> {
    if (this.closed || !this.ready || this.pending >= 128) return Promise.reject(Error("Ground owner unavailable"));
    this.pending++;
    const work = this.tail.then(task);
    this.tail = work
      .then(
        () => {},
        () => {},
      )
      .finally(() => {
        this.pending--;
      });
    return work;
  }
  add(item: GroundItem, revision: number) {
    if (revision !== this.revision + 1 || this.get(item.map, item.slot))
      throw Error("Invalid ground creation revision");
    const rows = this.maps.get(item.map) ?? new Map<number, GroundItem>();
    rows.set(item.slot, item);
    this.maps.set(item.map, rows);
    this.revision = revision;
  }
  remove(item: GroundItem, revision: number) {
    if (revision !== this.revision + 1 || this.get(item.map, item.slot)?.key !== item.key)
      throw Error("Invalid ground removal revision");
    this.maps.get(item.map)!.delete(item.slot);
    this.revision = revision;
  }
  forget(actor: Actor) {
    this.views.delete(actor);
  }
  refresh(actors: ReadonlyMap<number, Actor>, fresh?: string | ReadonlySet<string>) {
    if (!this.ready || this.closed) return;
    for (const a of actors.values()) {
      const rows = [...(this.maps.get(a.hero.MapNumber)?.values() ?? [])]
          .filter((g) => sourceViewport(g.x - a.hero.MapPosX, g.y - a.hero.MapPosY))
          .sort((a, b) => a.slot - b.slot),
        before = this.views.get(a) ?? new Map<number, string>(),
        after = new Map(rows.map((g) => [g.slot, g.key]));
      const removed = [...before].filter(([s, key]) => after.get(s) !== key).map(([s]) => s),
        added = rows.filter((g) => before.get(g.slot) !== g.key);
      for (let i = 0; i < removed.length; i += 255) a.send(groundRemoval(removed.slice(i, i + 255)));
      for (let i = 0; i < added.length; i += 255) a.send(groundSpawn(added.slice(i, i + 255), fresh));
      this.views.set(a, after);
    }
  }
  tick() {
    if (
      !this.ready ||
      this.closed ||
      this.expiring ||
      this.clock() - this.expiryAt < 1000 ||
      ![...this.maps.values()].some((rows) => [...rows.values()].some((g) => this.clock() > g.expiresAt + this.offset))
    )
      return;
    this.expiring = true;
    this.expiryAt = this.clock();
    void this.run(async () => {
      if (this.closed) return;
      const reply = await this.post!("ground-expire", { owner: this.owner });
      if (
        !reply ||
        !Array.isArray(reply.removed) ||
        reply.removed.length > 5100 ||
        reply.revision !== this.revision + (reply.removed.length ? 1 : 0)
      )
        throw Error("Invalid ground expiry reply");
      const removed = reply.removed.map(validateGround);
      for (const g of removed) if (this.get(g.map, g.slot)?.key !== g.key) throw Error("Stale expired ground slot");
      for (const g of removed) this.maps.get(g.map)!.delete(g.slot);
      this.revision = reply.revision;
      this.refresh(this.world.actors);
    })
      .catch(() => {
        this.ready = false;
        for (const a of this.world.actors.values()) a.disconnect();
      })
      .finally(() => {
        this.expiring = false;
      });
  }
  async close() {
    this.closed = true;
    await this.tail;
  }
}

interface ZenReward {
  source: number;
  generation: number;
  request: string;
  drops: readonly { map: number; x: number; y: number; money: number }[];
}
interface ItemRewardDrop {
  map: number;
  x: number;
  y: number;
  item: GeneratedItemRequest;
  looter: { account: string; name: string } | null;
}
interface ItemReward extends Omit<ZenReward, "drops"> {
  drops: readonly (ZenReward["drops"][number] | ItemRewardDrop)[];
}
