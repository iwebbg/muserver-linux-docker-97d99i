import { validateHero, type Hero } from "./character-packets.ts";
import { manaRegenerationPacket } from "./mana-regeneration.ts";
import type { Actor } from "./world.ts";
import { withWingBonus } from "./wing-bonus.ts";
export interface RestVitals {
  Life: number;
  MaxLife: number;
  Mana: number;
  MaxMana: number;
}
/** UserUseItem gObjRestPotionFill: ordinary3% every fifth resting second,
 * AddLife/AddMana and accessory options are zero in this admission scope. */
export function restVitals(hero: RestVitals) {
  if (
    ![hero.Life, hero.MaxLife, hero.Mana, hero.MaxMana].every(
      (n) => Number.isFinite(n) && n >= 0 && n <= 2147483647 && n === Math.fround(n),
    ) ||
    hero.Life <= 0 ||
    hero.MaxLife <= 0
  )
    throw Error("Unsupported resting vitals");
  const gain = (current: number, maximum: number) =>
    Math.min(maximum, Math.fround(current + Math.fround(Math.fround(maximum * 3) / 100)));
  return { Life: gain(hero.Life, hero.MaxLife), Mana: gain(hero.Mana, hero.MaxMana) };
}

export function restPackets(hero: RestVitals, ability: number) {
  const hp = Buffer.from([0xc1, 7, 0x26, 0xff, 0, 0, 0]);
  hp.writeUInt16BE(Math.trunc(hero.Life) & 65535, 4);
  return [hp, manaRegenerationPacket(hero.Mana, ability)];
}
export function restRecoveryReply(hero: Hero, result: any, revision: number, ability: number) {
  const expected = restVitals(withWingBonus(hero));
  if (
    !result ||
    result.ok !== true ||
    result.revision !== revision + 1 ||
    result.Life !== expected.Life ||
    result.Mana !== expected.Mana ||
    result.Inventory !== hero.Inventory
  )
    throw Error("Invalid resting recovery reply");
  const next = validateHero({ ...hero, Life: result.Life, Mana: result.Mana });
  return { next, packets: restPackets(next, ability) };
}
/** Per-selection owner counts the fifth call after earlier queued input. The
 * global pulse only coalesces work; missed calls never accumulate as a burst. */
export class RestRecovery {
  private at: number;
  private readonly pending = new WeakSet<Actor>();
  constructor(now: number) {
    this.at = now;
  }
  tick(actors: ReadonlyMap<number, Actor>, now: number) {
    if ((Math.trunc(now) - Math.trunc(this.at)) >>> 0 < 1000) return;
    this.at = now;
    for (const actor of actors.values()) {
      if (!actor.rest || actor.hero.Life <= 0 || !actor.restRecovery || this.pending.has(actor)) continue;
      this.pending.add(actor);
      try {
        const task = actor.restRecovery();
        if (task) void task.catch(() => actor.disconnect()).finally(() => this.pending.delete(actor));
        else this.pending.delete(actor);
      } catch {
        this.pending.delete(actor);
        actor.disconnect();
      }
    }
  }
}
