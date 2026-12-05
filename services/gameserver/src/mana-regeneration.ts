export interface ManaState {
  Class: number;
  Strength: number;
  Dexterity: number;
  Vitality: number;
  Energy: number;
  Mana: number;
  MaxMana: number;
}
export function maximumAbility(hero: Pick<ManaState, "Class" | "Strength" | "Dexterity" | "Vitality" | "Energy">) {
  if (
    ![0, 1, 16, 17, 32, 33, 48].includes(hero.Class) ||
    [hero.Strength, hero.Dexterity, hero.Vitality, hero.Energy].some((n) => !Number.isInteger(n) || n < 0 || n > 32767)
  )
    throw Error("Invalid ability state");
  return Math.trunc(
    [
      [0.2, 0.3, 0.3, 0.2],
      [0.15, 0.2, 0.3, 1],
      [0.3, 0.2, 0.3, 0.2],
      [0.2, 0.25, 0.3, 0.15],
    ][hero.Class >> 4]!.reduce(
      (sum, f, i) => sum + f * [hero.Strength, hero.Dexterity, hero.Vitality, hero.Energy][i]!,
      0,
    ),
  );
}
/** UserUseItem gObjManaPotionFill, one completed third-second counter cycle.
 * 0.037 is a C++ double literal, cast to float before adding to float Mana. */
export function regenerateMana(hero: ManaState, ability: number, safe: boolean) {
  const MaxAbility = maximumAbility(hero),
    maximum = Math.fround(hero.MaxMana);
  if (
    ![hero.Mana, hero.MaxMana].every((n) => Number.isFinite(n) && n >= 0 && n <= 2147483647) ||
    maximum > 2147483647 ||
    !Number.isInteger(ability) ||
    ability < 0 ||
    ability > 65535 ||
    typeof safe !== "boolean"
  )
    throw Error("Invalid mana regeneration state");
  let Mana = hero.Mana,
    Ability = ability,
    changed = false;
  if (Math.fround(Mana) < maximum) {
    Mana = Math.min(maximum, Math.fround(Math.fround(Mana) + Math.fround(maximum * 0.037)));
    changed = true;
  }
  if (Ability < MaxAbility) {
    const gain =
      (hero.Class >> 4 === 1 ? Math.trunc((MaxAbility * 5) / 100) : Math.trunc(MaxAbility / 100) * 3) + (safe ? 5 : 2);
    Ability = Math.min(MaxAbility, Ability + Math.max(1, gain));
    changed = true;
  }
  return Object.freeze({ Mana, Ability, MaxAbility, changed });
}

/** Source GCManaSend: plain C1/8/27/FF and two big-endian WORDs. */
export function manaRegenerationPacket(mana: number, ability: number) {
  if (
    !Number.isFinite(mana) ||
    mana < 0 ||
    mana > 2147483647 ||
    !Number.isInteger(ability) ||
    ability < 0 ||
    ability > 65535
  )
    throw Error("Invalid mana packet state");
  const packet = Buffer.from([0xc1, 8, 0x27, 0xff, 0, 0, 0, 0]);
  packet.writeUInt16BE(Math.trunc(mana) & 65535, 4);
  packet.writeUInt16BE(ability, 6);
  return packet;
}
import type { Actor } from "./world.ts";
import type { ManaRegenerationSettings } from "./config/mana-regeneration.ts";
/** Source gObjSecondProc calls once per second; a slow tick never catches up
 * with a burst. Counter phase is per selection, not per mutation/reply. */
export class ManaRegeneration {
  private at: number;
  private readonly counts = new WeakMap<Actor, number>();
  private readonly pending = new WeakSet<Actor>();
  private readonly settings: ManaRegenerationSettings;
  constructor(settings: ManaRegenerationSettings, now: number) {
    this.settings = settings;
    this.at = now;
  }
  tick(actors: ReadonlyMap<number, Actor>, now: number) {
    if (!this.settings.enabled || (Math.trunc(now) - Math.trunc(this.at)) >>> 0 < 1000) return;
    this.at = now;
    for (const actor of actors.values()) {
      const count = (this.counts.get(actor) ?? 0) + 1;
      this.counts.set(actor, count > 2 ? 0 : count);
      if (count <= 2 || !actor.regenerateMana || this.pending.has(actor)) continue;
      this.pending.add(actor);
      try {
        const task = actor.regenerateMana();
        if (task) void task.catch(() => actor.disconnect()).finally(() => this.pending.delete(actor));
        else this.pending.delete(actor);
      } catch {
        this.pending.delete(actor);
        actor.disconnect();
      }
    }
  }
}
