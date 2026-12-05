import type { Actor } from "./world.ts";
/** Source second clock, independent from natural-MP enable. One pending owner
 * task per selection; never catch up missed seconds or capture stale FillLife. */
export class PotionRecovery {
  private at: number;
  private readonly pending = new WeakSet<Actor>();
  constructor(now: number) {
    this.at = now;
  }
  tick(actors: ReadonlyMap<number, Actor>, now: number) {
    if ((Math.trunc(now) - Math.trunc(this.at)) >>> 0 < 1000) return;
    this.at = now;
    for (const actor of actors.values()) {
      if (actor.hero.Life <= 0) {
        actor.potionFill = undefined;
        continue;
      }
      if (!actor.potionFill || actor.potionFill.remaining <= 0 || !actor.recoverPotion || this.pending.has(actor))
        continue;
      this.pending.add(actor);
      try {
        const task = actor.recoverPotion();
        if (task) void task.catch(() => actor.disconnect()).finally(() => this.pending.delete(actor));
        else this.pending.delete(actor);
      } catch {
        this.pending.delete(actor);
        actor.disconnect();
      }
    }
  }
}
