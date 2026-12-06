import type { Actor } from "./world.ts";
/** A plain wing (12/0..6) with durability left in the wing slot (7); the excellent bits 0x01/0x02/0x04/0x20 are allowed on 12/3..6. */
export function wornWing(inventory: string) {
  const bytes = Buffer.from(inventory.slice(140, 160), "hex"),
    id = bytes[0]! | ((bytes[7]! & 128) << 1);
  const flags = bytes[7]! & 63;
  return (
    bytes.length === 10 &&
    id >= 384 &&
    id <= 390 &&
    bytes[2]! > 0 &&
    (flags === 0 || (id >= 387 && (flags & ~0x27) === 0))
  );
}
/** UserMagic gObjSecondDurDown: every tenth second of a selection the worn wing adds 1 to its small
 * counter; above 564 the counter resets and one durability point is lost (about every 94 minutes).
 * The counters live in memory only, like the source's m_DurabilitySmall. The global pulse only coalesces
 * work: missed seconds never accumulate as a burst. */
export class WingWear {
  private at: number;
  private readonly seconds = new WeakMap<Actor, number>();
  private readonly small = new WeakMap<Actor, number>();
  private readonly pending = new WeakSet<Actor>();
  constructor(now: number) {
    this.at = now;
  }
  tick(actors: ReadonlyMap<number, Actor>, now: number) {
    if ((Math.trunc(now) - Math.trunc(this.at)) >>> 0 < 1000) return;
    this.at = now;
    for (const actor of actors.values()) {
      const count = (this.seconds.get(actor) ?? 0) + 1;
      this.seconds.set(actor, count);
      if (count % 10 !== 0) continue;
      if (!wornWing(actor.hero.Inventory)) {
        this.small.delete(actor);
        continue;
      }
      const small = (this.small.get(actor) ?? 0) + 1;
      if (small <= 564 || !actor.wingWear || this.pending.has(actor)) {
        this.small.set(actor, small);
        continue;
      }
      this.small.set(actor, 0);
      this.pending.add(actor);
      try {
        const task = actor.wingWear();
        if (task) void task.catch(() => actor.disconnect()).finally(() => this.pending.delete(actor));
        else this.pending.delete(actor);
      } catch {
        this.pending.delete(actor);
        actor.disconnect();
      }
    }
  }
}
