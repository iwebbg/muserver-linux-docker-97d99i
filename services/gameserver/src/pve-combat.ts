import type { World, Actor } from "./world.ts";
import type { Monster } from "./monsters.ts";
import { normalWearSlot, weaponWearStep } from "./combat-wear.ts";
import { MonsterContributions, monsterExperience } from "./monster-experience.ts";
import {
  resolveNormalHit,
  attackActionPacket,
  damagePacket,
  deathPacket,
  legacyCombatRandom,
} from "./normal-combat.ts";
export interface ExperienceAward {
  target: number;
  experience: number;
  damage: number;
}
export interface CombatCost {
  ammo: boolean;
  wear: 0 | 1 | null;
}
/** One world owner commits HP/death synchronously after each durable cost.
 * Awaiting another actor's reward queue would deadlock simultaneous kills;
 * the socket owner queues those awards and only awaits its own inline award. */
export class PveCombat {
  private readonly hits = new WeakMap<Monster, MonsterContributions>();
  private readonly counters = new WeakMap<Actor, Map<string, number>>();
  readonly deaths = new WeakMap<Monster, number>();
  private readonly world: World;
  private readonly clock: () => number;
  private readonly random: () => number;
  constructor(world: World, clock: () => number, random = legacyCombatRandom) {
    this.world = world;
    this.clock = clock;
    this.random = random;
  }
  async attack(actor: Actor, target: number, direction: number) {
    const world = this.world;
    if (world.actors.get(actor.id) !== actor || actor.hero.Life <= 0) return;
    world.sync(actor);
    const monster = world.combatTarget(actor, target),
      profile = world.combatProfile(actor);
    if (!monster || !profile || !actor.combatCost || !actor.awardExperience) return;
    actor.hero.MapDir = direction;
    actor.revision++;
    world.equipmentChanged(actor, attackActionPacket(actor.id, direction));
    const right = profile.items[0]?.definition ?? -1,
      left = profile.items[1]?.definition ?? -1;
    const ammo =
      actor.hero.Class >> 4 === 2 &&
      ((right >= 136 && right < 143) || right === 144 || (left >= 128 && left < 135) || left === 145);
    // The source consumes ammunition on misses as well as hits.
    const hit = resolveNormalHit(profile, actor.hero.cLevel, monster.attributes, this.random);
    const slot = hit.wearWeapon ? normalWearSlot(profile, actor.hero.Class, this.random) : null;
    const bytes = Buffer.from(actor.hero.Inventory, "hex");
    let counters = this.counters.get(actor);
    if (!counters) {
      counters = new Map();
      this.counters.set(actor, counters);
    }
    // Durability changes/repair must not reset the transient counter. Serialized
    // weapons retain it through bag moves; identical legacy unnumbered weapons
    // conservatively share it. Bound state to identities still in this inventory.
    const keyAt = (at: number) =>
      bytes.subarray(at * 10, at * 10 + 2).toString("hex") + bytes.subarray(at * 10 + 3, at * 10 + 10).toString("hex");
    const present = new Set(Array.from({ length: 76 }, (_, at) => keyAt(at)));
    for (const key of counters.keys()) if (!present.has(key)) counters.delete(key);
    const item = slot === null ? null : profile.items[slot],
      key = slot === null ? null : keyAt(slot);
    const step =
      item && slot !== null && key
        ? weaponWearStep(item, bytes[slot * 10 + 2]!, counters.get(key) ?? 0, monster.attributes.defense)
        : null;
    const wear = step?.wear ? (slot as 0 | 1) : null;
    if ((ammo || wear !== null) && !(await actor.combatCost({ ammo, wear }))) return;
    if (key && step) counters.set(key, step.counter);
    // A shot accepted before a DB wait may find its target already killed.
    // Its committed ammo cost stays spent, but it cannot hit a replacement ID.
    if (world.actors.get(actor.id) !== actor || world.monsters.get(target) !== monster || monster.life <= 0) return;
    if (hit.damage <= 0) {
      actor.send(damagePacket(target, 0, hit.flags));
      return;
    }
    let ledger = this.hits.get(monster);
    if (!ledger) {
      ledger = new MonsterContributions(monster, (a) => world.actors.get(a.id) === a);
      this.hits.set(monster, ledger);
    }
    ledger.hit(actor, hit.damage, this.clock());
    monster.life = Math.max(0, monster.life - hit.damage);
    if (monster.life > 0) {
      actor.send(damagePacket(target, hit.damage, hit.flags));
      return;
    }
    this.deaths.set(monster, this.clock());
    world.monsterEvent(monster, deathPacket(target));
    // Source prunes actual current positions before division, not route endpoints.
    for (const a of world.actors.values()) world.sync(a);
    const awards = ledger
      .eligible(this.clock())
      .map((row) => ({
        actor: row.actor,
        award: {
          target,
          damage: row.actor === actor ? hit.damage : 0,
          experience: monsterExperience(
            row.actor.hero.cLevel,
            monster.attributes.level,
            monster.map,
            row.damage,
            monster.maxLife,
            world.gameplay.experienceRate,
            this.random,
          ),
        },
      }))
      .filter(({ award }) => award.experience > 0);
    // Freeze all amounts before the first DB await. Deliver other actors even
    // if this connection's own award fails; queues must never cross-await.
    for (const row of awards)
      if (row.actor !== actor) {
        const queued = row.actor.awardExperience?.(row.award, false);
        if (queued) void queued.catch(() => row.actor.disconnect());
      }
    const own = awards.find((row) => row.actor === actor);
    if (own) await actor.awardExperience(own.award, true);
    this.hits.delete(monster);
  }
}
