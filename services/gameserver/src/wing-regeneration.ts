import type { Actor } from "./world.ts";
/** UserUseItem gObjRestPotionFill, the not-resting branch: Fairy Wings (12/0) carry the life regeneration
 * option, worth Option3 percent (1..4) of the maximum Life while the wing has durability. */
export function wingRegenerationPercent(inventory: string) {
  const bytes = Buffer.from(inventory.slice(140, 160), "hex");
  if (bytes.length !== 10 || (bytes[0]! | ((bytes[7]! & 128) << 1)) !== 384 || bytes[2]! < 1) return 0;
  return (bytes[1]! & 3) + (bytes[7]! & 64 ? 4 : 0);
}
/** Every seventh counted second the wing returns percent of MaxLife through the owner's own connection.
 * Corrections: a dead player gets nothing (the source never tests Life and would raise a corpse), and no
 * durable write is made when Life is already full. */
export class WingRegeneration {
  private at: number;
  private readonly counts = new WeakMap<Actor, number>();
  private readonly pending = new WeakSet<Actor>();
  constructor(now: number) {
    this.at = now;
  }
  tick(actors: ReadonlyMap<number, Actor>, now: number) {
    if ((Math.trunc(now) - Math.trunc(this.at)) >>> 0 < 1000) return;
    this.at = now;
    for (const actor of actors.values()) {
      const percent = actor.rest || actor.hero.Life <= 0 ? 0 : wingRegenerationPercent(actor.hero.Inventory);
      if (!percent) {
        this.counts.delete(actor);
        continue;
      }
      const count = (this.counts.get(actor) ?? 0) + 1;
      if (count <= 6) {
        this.counts.set(actor, count);
        continue;
      }
      this.counts.set(actor, 0);
      const maximum = actor.hero.MaxLife;
      if (!actor.healed || this.pending.has(actor) || !(actor.hero.Life < maximum)) continue;
      const amount = Math.fround(Math.fround(maximum * percent) / 100);
      if (!(amount > 0 && amount <= 65535)) continue;
      this.pending.add(actor);
      void actor
        .healed(amount)
        .catch(() => actor.disconnect())
        .finally(() => this.pending.delete(actor));
    }
  }
}
