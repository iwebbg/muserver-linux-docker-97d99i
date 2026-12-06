import type { Actor } from "./world.ts";
import { wingOption } from "./combat-profile.ts";
import { withWingBonus } from "./wing-bonus.ts";
/** UserUseItem gObjRestPotionFill, the not-resting branch: a worn wing whose additional option is life
 * regeneration (12/0, or a second-generation wing per wingOption) returns Option3 percent (1..4) of the maximum
 * Life while it has durability. Only supported wings count (no skill bit, no excellent bits except 0x20). */
export function wingRegenerationPercent(inventory: string) {
  const bytes = Buffer.from(inventory.slice(140, 160), "hex"),
    id = bytes.length === 10 ? bytes[0]! | ((bytes[7]! & 128) << 1) : 0;
  if (id < 384 || id > 390 || bytes[2]! < 1 || bytes[1]! & 128) return 0;
  const flags = bytes[7]! & 63;
  if (flags !== 0 && !(id >= 387 && (flags & ~0x27) === 0)) return 0;
  return wingOption(id - 384, flags) === "regeneration" ? (bytes[1]! & 3) + (bytes[7]! & 64 ? 4 : 0) : 0;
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
      const maximum = withWingBonus(actor.hero).MaxLife;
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
