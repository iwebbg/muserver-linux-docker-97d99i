import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { appearance, type Hero } from "./character-packets.ts";
export interface Actor {
  id: number;
  hero: Hero;
  account: string;
  epoch: string;
  revision: number;
  visible: Set<number>;
  send: (packet: Buffer) => void;
  disconnect: () => void;
  budget: number;
  budgetAt: number;
}
export class World {
  readonly actors = new Map<number, Actor>();
  private readonly terrain: Map<number, Buffer>;
  constructor(terrain: Map<number, Buffer>) {
    this.terrain = terrain;
  }
  static async load(directory: string) {
    const maps = new Map<number, Buffer>();
    for (let map = 0; map < 12; map++) {
      try {
        const data = await readFile(resolve(directory, `Terrain${map + 1}.att`));
        if (data.length !== 65539 || data[1] !== 255 || data[2] !== 255) throw Error("Invalid terrain");
        maps.set(map, Buffer.from(data.subarray(3)));
      } catch (error) {
        if (map === 0) throw error;
      }
    }
    return new World(maps);
  }
  valid(map: number, x: number, y: number) {
    const terrain = this.terrain.get(map);
    return Boolean(
      terrain &&
      Number.isInteger(x) &&
      Number.isInteger(y) &&
      x >= 0 &&
      x <= 255 &&
      y >= 0 &&
      y <= 255 &&
      (terrain[y * 256 + x]! & 12) === 0,
    );
  }
  add(actor: Actor) {
    if (!this.valid(actor.hero.MapNumber, actor.hero.MapPosX, actor.hero.MapPosY))
      throw Error("Character is on unavailable/blocked terrain");
    for (const other of this.actors.values())
      if (other.hero.Name === actor.hero.Name) {
        other.disconnect();
        this.remove(other);
      }
    this.actors.set(actor.id, actor);
    this.refresh();
  }
  remove(actor: Actor) {
    if (this.actors.get(actor.id) === actor) {
      this.actors.delete(actor.id);
      this.refresh();
    }
  }
  private visible(a: Actor, b: Actor) {
    return (
      a !== b &&
      a.hero.MapNumber === b.hero.MapNumber &&
      Math.abs(a.hero.MapPosX - b.hero.MapPosX) <= 15 &&
      Math.abs(a.hero.MapPosY - b.hero.MapPosY) <= 15
    );
  }
  private refresh() {
    for (const actor of this.actors.values()) {
      const visible = new Set(
        [...this.actors.values()].filter((other) => this.visible(actor, other)).map((other) => other.id),
      );
      for (const id of actor.visible)
        if (!visible.has(id)) actor.send(Buffer.from([0xc1, 6, 0x14, 1, id >>> 8, id & 255]));
      const additions = [...visible].filter((id) => !actor.visible.has(id)).map((id) => this.actors.get(id)!);
      if (additions.length) {
        const out = Buffer.alloc(5 + 32 * additions.length);
        out[0] = 0xc2;
        out.writeUInt16BE(out.length, 1);
        out[3] = 0x12;
        out[4] = additions.length;
        additions.forEach((other, i) => {
          const at = 5 + i * 32,
            h = other.hero;
          out.writeUInt16BE(other.id | 0x8000, at);
          out[at + 2] = h.MapPosX;
          out[at + 3] = h.MapPosY;
          appearance(h).copy(out, at + 4);
          out.write(h.Name, at + 18, 10, "ascii");
          out[at + 28] = h.MapPosX;
          out[at + 29] = h.MapPosY;
          out[at + 30] = (h.MapDir << 4) | (h.PkLevel & 15);
        });
        actor.send(out);
      }
      actor.visible = visible;
    }
  }
  private broadcast(actor: Actor, packet: Buffer) {
    for (const other of this.actors.values()) if (other === actor || this.visible(other, actor)) other.send(packet);
  }
  position(actor: Actor) {
    actor.send(Buffer.from([0xc1, 7, 0x11, actor.id >>> 8, actor.id & 255, actor.hero.MapPosX, actor.hero.MapPosY]));
  }
  move(actor: Actor, packet: Buffer) {
    if (packet.length < 6) throw Error("Invalid movement packet");
    const count = packet[5]! & 15,
      dir = packet[5]! >> 4;
    if (count > 13 || dir > 7 || packet.length !== 6 + Math.ceil(count / 2)) throw Error("Invalid movement path");
    const now = performance.now();
    actor.budget = Math.min(14, actor.budget + (now - actor.budgetAt) / 200);
    actor.budgetAt = now;
    let x = packet[3]!,
      y = packet[4]!;
    const start = actor.hero;
    if (x !== start.MapPosX || y !== start.MapPosY || actor.budget < count) {
      this.position(actor);
      return;
    }
    const deltas = [
      [-1, -1],
      [0, -1],
      [1, -1],
      [1, 0],
      [1, 1],
      [0, 1],
      [-1, 1],
      [-1, 0],
    ];
    for (let i = 0; i < count; i++) {
      const value = packet[6 + (i >> 1)]!,
        step = i & 1 ? value & 15 : value >> 4;
      if (step > 7) throw Error("Invalid movement direction");
      const [dx, dy] = deltas[step]!;
      x += dx!;
      y += dy!;
      if (!this.valid(start.MapNumber, x, y)) {
        this.position(actor);
        return;
      }
    }
    actor.budget -= count;
    start.MapPosX = x;
    start.MapPosY = y;
    start.MapDir = dir;
    actor.revision++;
    this.refresh();
    this.broadcast(actor, Buffer.from([0xc1, 8, 0x10, actor.id >>> 8, actor.id & 255, x, y, dir << 4]));
  }
  turn(actor: Actor, packet: Buffer) {
    if (packet.length !== 5 || packet[3]! > 7 || packet[4] !== 102) throw Error("Unsupported actor action");
    actor.hero.MapDir = packet[3]!;
    actor.revision++;
    this.broadcast(actor, Buffer.from([0xc1, 7, 0x18, actor.id >>> 8, actor.id & 255, packet[3]!, 102]));
  }
}
