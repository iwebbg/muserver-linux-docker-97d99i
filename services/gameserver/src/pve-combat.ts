import { checkAttackSpeed, initialAttackSpeedState, type AttackSpeedState } from "./attack-speed.ts";
import { readAttackSpeedSettings, type AttackSpeedSettings } from "./config/attack-speed.ts";
import { log } from "./logger.ts";
import { wornHelper } from "./combat-profile.ts";
import { skillClassAllowed } from "./skills/definitions.ts";
import {
  physicalSpells,
  meleeDurationSpells,
  skillDamage,
  durationCastPacket,
  blockingPacket,
  durationSpells,
  coldEffect,
  poisonEffect,
  resistanceEffect,
  resolveSpellHit,
  spellAnimationPacket,
  targetedSpells,
} from "./spell-combat.ts";
import { spellVitals } from "./spell-cost.ts";
import { manaRegenerationPacket } from "./mana-regeneration.ts";
import type { NormalHit } from "./normal-combat.ts";
import type { World, Actor } from "./world.ts";
import type { Monster } from "./monsters.ts";
import { monsterStaggerRoll } from "./monster-stagger.ts";
import { absorbWithManaShield, magicCancelPacket, manaShieldEffect } from "./mana-shield.ts";
import { resolveMonsterHit, ordinaryMonsterAttack } from "./monster-combat.ts";
import { monsterDirection } from "./monster-ai.ts";
import { armorWearSlot, armorWearStep, normalWearSlot, weaponWearStep } from "./combat-wear.ts";
import { MonsterContributions, monsterExperienceOf, monsterDropMoney, partyExperience } from "./monster-experience.ts";
import { vipActive } from "./vip-command.ts";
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
  preserveMana?: boolean;
}
export interface SpellCost {
  readonly skill: number;
  readonly wear: 0 | 1 | null;
  /** Elf Heal: Life gained, committed with the cost. */
  readonly heal?: number;
}
export interface CombatCost {
  ammo: boolean;
  wear: 0 | 1 | null;
}
/** One world owner commits HP/death synchronously after each durable cost.
 * Awaiting another actor's reward queue would deadlock simultaneous kills;
 * the socket owner queues those awards and only awaits its own inline award. */
/** Skills 27 Defense (+(level+1)*2 + energy/8) and 28 Attack (+(level+1)*3 + energy/7); the receiver's Wizard class loses
 * 10% of the value and its Knight class gains 10% (float32, truncated). */
export function elfBuffValue(skillId: number, level: number, energy: number, receiverClassCode: number) {
  const raw = Math.fround(
      skillId === 27
        ? Math.fround((level + 1) * 2) + Math.trunc(energy / 8)
        : Math.fround((level + 1) * 3) + Math.fround(energy / 7),
    ),
    receiverClass = receiverClassCode >> 4,
    adjusted =
      receiverClass === 0
        ? Math.fround(raw - Math.fround(raw / 10))
        : receiverClass === 1
          ? Math.fround(raw + Math.fround(raw / 10))
          : raw;
  return Math.trunc(adjusted);
}
export class PveCombat {
  private readonly speed = new WeakMap<Actor, AttackSpeedState>();
  private readonly speedClosed = new WeakSet<Actor>();
  private readonly speedSettings: AttackSpeedSettings;
  private readonly hits = new WeakMap<Monster, MonsterContributions>();
  private readonly counters = new WeakMap<Actor, Map<string, number>>();
  /** gObj UseMagicTime/UseMagicCount: any committed cast authorizes up to five 0x1D packets for 8s. */
  private readonly casts = new WeakMap<Actor, { at: number; count: number }>();
  private readonly blocking = new Map<Actor, number>();
  private readonly softened = new Map<Monster, number>();
  private readonly shields = new Map<Actor, { percent: number; until: number }>();
  /** Elf Defense (27) and Attack (28) buffs on their receiver: bonus value and expiry. */
  private readonly buffs = new Map<Actor, Map<number, { value: number; until: number }>>();
  private buff(actor: Actor, skill: number) {
    return this.buffs.get(actor)?.get(skill)?.value ?? 0;
  }
  private readonly incoming = new WeakSet<Monster>();
  readonly deaths = new WeakMap<Monster, number>();
  private readonly world: World;
  private readonly clock: () => number;
  private readonly random: () => number;
  constructor(
    world: World,
    clock: () => number,
    random = legacyCombatRandom,
    speedSettings = readAttackSpeedSettings(),
  ) {
    this.speedSettings = speedSettings;
    this.world = world;
    this.clock = clock;
    this.random = random;
  }
  private admitSpeed(actor: Actor, profile: { detectionIntervalMs: number; weaponInHand: boolean }, spell: boolean) {
    if (this.speedClosed.has(actor)) return false;
    let state = this.speed.get(actor);
    if (!state) {
      state = initialAttackSpeedState();
      this.speed.set(actor, state);
    }
    const result = checkAttackSpeed(
      state,
      this.speedSettings,
      this.clock(),
      profile.detectionIntervalMs,
      profile.weaponInHand,
      spell,
    );
    if (result === "kick") {
      this.speedClosed.add(actor);
      log("warn", "attack_speed_kick", { character: actor.hero.Name, count: state.kicks });
      actor.disconnect();
    }
    return result === "allow";
  }
  deathDraw() {
    return this.random();
  }
  scheduleMonsterAttack(monster: Monster, target: Actor) {
    if (
      !this.world.monsterCombat.enabled ||
      !ordinaryMonsterAttack(monster) ||
      this.incoming.has(monster) ||
      !target.monsterAttack
    )
      return;
    this.incoming.add(monster);
    try {
      const queued = target.monsterAttack(monster);
      if (queued) void queued.catch(() => target.disconnect()).finally(() => this.incoming.delete(monster));
      else this.incoming.delete(monster);
    } catch {
      this.incoming.delete(monster);
      target.disconnect();
    }
  }
  /** Runs on the target's bounded session queue, sharing its inventory revision.
   * Admission and RNG happen after queued inventory/stat/movement operations. */
  async monsterAttack(monster: Monster, actor: Actor) {
    const world = this.world;
    if (!world.monsterCombat.enabled || !ordinaryMonsterAttack(monster)) return;
    world.sync(actor);
    if (!world.monsterAttackTarget(monster, actor) || !actor.receivedDamage) return;
    const profile = world.combatProfile(actor);
    if (!profile || monster.attributes.attackRating < 1 || (monster.attributes.level << 16) >> 16 < 1) return;
    const direction = monsterDirection(actor.hero.MapPosX - monster.x, actor.hero.MapPosY - monster.y);
    monster.direction = direction;
    world.monsterEvent(monster, attackActionPacket(monster.id, direction));
    const hit = resolveMonsterHit(
      monster.attributes,
      { defense: profile.defense + this.buff(actor, 27), blocking: profile.blocking },
      this.random,
    );
    if (hit.damage < 1) {
      actor.send(damagePacket(actor.id, 0, hit.flags));
      return;
    }
    // gObjAttack: an active blocking stance halves hits above 1 before the Mana Shield absorbs.
    const blocked = this.blocking.has(actor) && hit.damage > 1 ? hit.damage >> 1 : hit.damage,
      // gObjAngelSprite: a Guardian Angel with durability keeps 8/10 of hits above 1 (float32 product).
      pet = wornHelper(Buffer.from(actor.hero.Inventory, "hex")),
      halved =
        pet?.definition === 416 && pet.durability > 0 && blocked > 1
          ? Math.trunc(Math.fround(Math.fround(blocked * 8) / 10))
          : blocked,
      shield = this.shields.get(actor),
      absorbed = shield ? absorbWithManaShield(shield.percent, actor.hero.Mana, halved) : null,
      damage = absorbed ? absorbed.damage : halved,
      bytes = Buffer.from(actor.hero.Inventory, "hex"),
      slot = armorWearSlot(profile, this.random),
      item = slot === null ? null : profile.items[slot];
    let counters = this.counters.get(actor);
    if (!counters) {
      counters = new Map();
      this.counters.set(actor, counters);
    }
    const keyAt = (at: number) =>
      bytes.subarray(at * 10, at * 10 + 2).toString("hex") + bytes.subarray(at * 10 + 3, at * 10 + 10).toString("hex");
    const present = new Set(Array.from({ length: 76 }, (_, at) => keyAt(at)));
    for (const key of counters.keys()) if (!present.has(key)) counters.delete(key);
    const key = slot === null ? null : keyAt(slot),
      definition = item ? world.itemDefinition(item.definition) : undefined;
    const step =
      item && slot !== null && key && definition
        ? armorWearStep(item, definition, bytes[slot * 10 + 2]!, counters.get(key) ?? 0, monster.attributes.damageMin)
        : null;
    // gObjAttack rolls the target reaction only at damage>=5, after armor RNG.
    let reaction = false;
    if (damage >= 5) {
      const value = this.random();
      if (!Number.isInteger(value) || value < 0 || value > 32767) throw Error("Invalid reaction random source");
      // gObjUniriaSprite: a Horn of Unilia with durability stops the reaction flag, not the roll.
      reaction = value % 4 === 0 && !(pet?.definition === 418 && pet.durability > 0);
    }
    if (
      !(await actor.receivedDamage({
        damage,
        wear: step?.wear ? slot : null,
        ...(absorbed ? { mana: absorbed.mana } : {}),
      }))
    )
      return;
    if (world.actors.get(actor.id) !== actor) return;
    if (key && step) counters.set(key, step.counter);
    if (actor.hero.Life <= 0) world.playerDied(actor);
    else actor.send(damagePacket(actor.id, damage, hit.flags, reaction));
  }
  async attack(actor: Actor, target: number, direction: number) {
    const world = this.world;
    if (world.actors.get(actor.id) !== actor || actor.hero.Life <= 0) return;
    world.sync(actor);
    const monster = world.combatTarget(actor, target),
      profile = world.combatProfile(actor);
    if (!monster || !profile || !actor.combatCost || !actor.awardExperience) return;
    if (!this.admitSpeed(actor, profile, false)) return;
    actor.hero.MapDir = direction;
    actor.revision++;
    world.equipmentChanged(actor, attackActionPacket(actor.id, direction));
    await this.strike(actor, monster, profile);
  }
  /** gObjAttack for a normal hit: ammunition (also on misses), weapon wear and landing. Shared by
   * the plain attack and by Multi Arrow, which calls gObjAttack once per target. */
  private async strike(
    actor: Actor,
    monster: Monster,
    profile: NonNullable<ReturnType<World["combatProfile"]>>,
    skill?: number,
    announce = false,
  ) {
    if (!actor.combatCost) return;
    const right = profile.items[0]?.definition ?? -1,
      left = profile.items[1]?.definition ?? -1;
    const ammo =
      this.world.decreaseElfArrows &&
      actor.hero.Class >> 4 === 2 &&
      ((right >= 136 && right < 143) || right === 144 || (left >= 128 && left < 135) || left === 145);
    // Ice Age rolls its 40% hold (skipped while already held) before any damage draw.
    const hold = skill !== 51 || (!this.world.monsterHardenActive(monster) && this.random() % 100 < 40);
    // The source consumes ammunition on misses as well as hits.
    const plain = resolveNormalHit(
      profile,
      actor.hero.cLevel,
      this.targetOf(monster),
      this.random,
      this.buff(actor, 28),
    );
    // gObjAttack: a worn Satan (+30%, 3 Life) or Dinorant (+15%, 1 Life) with durability boosts every hit that
    // reaches the damage stage, before the skill multiplier. The Life cost is committed first; a cost the
    // owner would not survive is refused with no bonus instead of silently leaving Life at 0.
    const helper = wornHelper(Buffer.from(actor.hero.Inventory, "hex")),
      boost =
        plain.flags !== 0x20 &&
        helper &&
        helper.durability > 0 &&
        (helper.definition === 417 || helper.definition === 419)
          ? helper.definition === 417
            ? { cost: 3 as const, percent: 130 }
            : { cost: 1 as const, percent: 115 }
          : null,
      boosted = boost && actor.helperCost && actor.hero.Life > boost.cost ? boost : null;
    if (boosted && !(await actor.helperCost!(boosted.cost))) return;
    const base = boosted ? { ...plain, damage: Math.trunc(Math.imul(plain.damage, boosted.percent) / 100) } : plain;
    const hit =
      skill === undefined
        ? base
        : {
            ...base,
            damage: skillDamage(skill, base.damage, actor.hero.Energy, actor.hero.Class, this.helperOf(actor)),
          };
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
    const stagger = monsterStaggerRoll(hit.damage, this.random);
    if ((ammo || wear !== null) && !(await actor.combatCost({ ammo, wear }))) return;
    if (key && step) counters.set(key, step.counter);
    await this.landHit(actor, monster, hit, stagger, announce ? skill : undefined, hold);
  }
  /** Skill 16 Mana Shield on oneself or a visible member of the caster's party (see mana-shield.ts). */
  async manaShield(actor: Actor, target: number) {
    const world = this.world;
    if (world.actors.get(actor.id) !== actor || actor.hero.Life <= 0 || actor.travel || !actor.spellCost) return;
    world.sync(actor);
    const receiver = world.actors.get(target);
    if (
      !receiver ||
      receiver.hero.Life <= 0 ||
      receiver.travel ||
      (receiver !== actor && (!world.parties.sameParty(actor, receiver) || !actor.visible.has(receiver.id)))
    )
      return;
    const skill = world.skillDefinition(16),
      profile = world.combatProfile(actor);
    if (!skill || !profile) return;
    const vitals = spellVitals({ ...actor.hero, MagicList: world.magicList(actor) }, actor.ability ?? 0, skill);
    if (!vitals.ok && vitals.reason !== "not_enough_mana" && vitals.reason !== "not_enough_ability") return;
    if (!this.admitSpeed(actor, profile, true) || !vitals.ok) return;
    const effect = manaShieldEffect(actor.hero, world.manaShield);
    try {
      if (!(await actor.spellCost({ skill: 16, wear: null }))) return;
      if (world.actors.get(actor.id) !== actor || actor.hero.Life <= 0) return;
      // The effect needs a live receiver; the cost is already committed like any cast whose target left.
      if (world.actors.get(receiver.id) !== receiver || receiver.hero.Life <= 0) return;
      this.shields.set(receiver, { percent: effect.percent, until: this.clock() + effect.seconds * 1000 });
      const packet = spellAnimationPacket(16, actor.id, receiver.id, true);
      // The caster sees the receiver, so the viewport broadcast already reaches the caster.
      receiver.send(packet);
      world.equipmentChanged(receiver, packet);
    } finally {
      if (world.actors.get(actor.id) === actor) actor.send(manaRegenerationPacket(actor.hero.Mana, actor.ability ?? 0));
    }
  }
  /** NPC buffer types (config/commands/NPCBuffers.json) this server can apply; the others are refused without a charge. */
  npcBufferSupported(type: number) {
    return type >= 2 && type <= 4;
  }
  /** Whether the effect of an NPC buffer type is still running on the actor. */
  npcBufferActive(actor: Actor, type: number) {
    if (type === 2) return (this.shields.get(actor)?.until ?? 0) > this.clock();
    if (type === 3 || type === 4) return (this.buffs.get(actor)?.get(type === 3 ? 27 : 28)?.until ?? 0) > this.clock();
    return false;
  }
  /** Applies a paid NPC buffer to the actor. Mana Shield (type 2) uses the Wizard formula with the actor's own
   * Dexterity/Energy; the Elf orbs (3 Defense, 4 Damage) the skill 27/28 value at skill level 0 with the actor's own Energy for 60 s
   * (assumption: the original NPC code is not available). */
  applyNpcBuffer(actor: Actor, type: number) {
    const world = this.world;
    if (world.actors.get(actor.id) !== actor || actor.hero.Life <= 0) return false;
    if (type === 2) {
      const effect = manaShieldEffect(actor.hero, world.manaShield),
        packet = spellAnimationPacket(16, actor.id, actor.id, true);
      this.shields.set(actor, { percent: effect.percent, until: this.clock() + effect.seconds * 1000 });
      actor.send(packet);
      world.equipmentChanged(actor, packet);
      return true;
    }
    if (type === 3 || type === 4) {
      const skillId = type === 3 ? 27 : 28;
      let set = this.buffs.get(actor);
      if (!set) this.buffs.set(actor, (set = new Map()));
      set.set(skillId, {
        value: elfBuffValue(skillId, 0, actor.hero.Energy, actor.hero.Class),
        until: this.clock() + 60000,
      });
      const packet = spellAnimationPacket(skillId, actor.id, actor.id, true);
      actor.send(packet);
      world.equipmentChanged(actor, packet);
      return true;
    }
    return false;
  }
  /** Skill 18 Defense (Knight/Magic Gladiator): needs a left-hand shield (group 6, index 4+) with the
   * skill bit; for 4 s monster hits are halved. The source spends MP even without the shield and lets
   * any later skill cast end the stance; here a refused cast is free and only time ends it. */
  async block(actor: Actor) {
    const world = this.world;
    if (world.actors.get(actor.id) !== actor || actor.hero.Life <= 0 || actor.travel || !actor.spellCost) return;
    world.sync(actor);
    const skill = world.skillDefinition(18),
      profile = world.combatProfile(actor),
      bytes = Buffer.from(actor.hero.Inventory, "hex"),
      shield = bytes[10]! | ((bytes[17]! & 128) << 1);
    if (!skill || !profile || shield < 6 * 32 + 4 || shield >= 7 * 32 || (bytes[11]! & 128) === 0) return;
    const vitals = spellVitals({ ...actor.hero, MagicList: world.magicList(actor) }, actor.ability ?? 0, skill);
    if (!vitals.ok && vitals.reason !== "not_enough_mana" && vitals.reason !== "not_enough_ability") return;
    if (!this.admitSpeed(actor, profile, true) || !vitals.ok) return;
    try {
      if (!(await actor.spellCost({ skill: 18, wear: null }))) return;
      if (world.actors.get(actor.id) !== actor || actor.hero.Life <= 0) return;
      this.blocking.set(actor, this.clock() + 4000);
      world.equipmentChanged(actor, blockingPacket(actor.id, actor.hero.MapDir));
    } finally {
      if (world.actors.get(actor.id) === actor) actor.send(manaRegenerationPacket(actor.hero.Mana, actor.ability ?? 0));
    }
  }
  /** Skills 27 Defense (+(level+1)*2 + energy/8) and 28 Attack (+(level+1)*3 + energy/7) for 60 s on the
   * caster or a visible member of the caster's party; the receiver's Wizard class loses 10% of the value
   * and its Knight class gains 10% (float32, truncated). The source applies them to any player index at
   * any range with no party check; that is not ported. */
  async elfBuff(actor: Actor, skillId: 27 | 28, target: number) {
    const world = this.world;
    if (world.actors.get(actor.id) !== actor || actor.hero.Life <= 0 || actor.travel || !actor.spellCost) return;
    world.sync(actor);
    const receiver = world.actors.get(target);
    if (
      !receiver ||
      receiver.hero.Life <= 0 ||
      receiver.travel ||
      (receiver !== actor && (!world.parties.sameParty(actor, receiver) || !actor.visible.has(receiver.id)))
    )
      return;
    const skill = world.skillDefinition(skillId),
      profile = world.combatProfile(actor);
    if (!skill || !profile) return;
    const vitals = spellVitals({ ...actor.hero, MagicList: world.magicList(actor) }, actor.ability ?? 0, skill);
    if (!vitals.ok && vitals.reason !== "not_enough_mana" && vitals.reason !== "not_enough_ability") return;
    if (!this.admitSpeed(actor, profile, true) || !vitals.ok) return;
    const magic = Buffer.from(actor.hero.MagicList, "hex"),
      slot = Array.from({ length: 20 }, (_, i) => magic[i * 3]).indexOf(skillId),
      level = slot < 0 ? 0 : magic[slot * 3 + 1]! & 7,
      value = elfBuffValue(skillId, level, actor.hero.Energy, receiver.hero.Class);
    try {
      if (!(await actor.spellCost({ skill: skillId, wear: null }))) return;
      if (world.actors.get(actor.id) !== actor || actor.hero.Life <= 0) return;
      if (world.actors.get(receiver.id) !== receiver || receiver.hero.Life <= 0) return;
      let set = this.buffs.get(receiver);
      if (!set) this.buffs.set(receiver, (set = new Map()));
      set.set(skillId, { value, until: this.clock() + 60000 });
      const packet = spellAnimationPacket(skillId, actor.id, receiver.id, true);
      receiver.send(packet);
      world.equipmentChanged(receiver, packet);
    } finally {
      if (world.actors.get(actor.id) === actor) actor.send(manaRegenerationPacket(actor.hero.Mana, actor.ability ?? 0));
    }
  }
  /** Skill 26 Heal (Elf) on oneself or a visible member of the caster's party: (level+1)*5 + energy/5
   * Life up to the maximum. The source accepts any player index at any distance and no party; that is
   * not ported. A member's Life is committed on the member's own connection after the caster pays. */
  async heal(actor: Actor, target: number) {
    const world = this.world;
    if (world.actors.get(actor.id) !== actor || actor.hero.Life <= 0 || actor.travel || !actor.spellCost) return;
    world.sync(actor);
    const receiver = world.actors.get(target);
    if (
      !receiver ||
      receiver.hero.Life <= 0 ||
      receiver.travel ||
      (receiver !== actor &&
        (!receiver.healed || !world.parties.sameParty(actor, receiver) || !actor.visible.has(receiver.id)))
    )
      return;
    const skill = world.skillDefinition(26),
      profile = world.combatProfile(actor);
    if (!skill || !profile) return;
    const vitals = spellVitals({ ...actor.hero, MagicList: world.magicList(actor) }, actor.ability ?? 0, skill);
    if (!vitals.ok && vitals.reason !== "not_enough_mana" && vitals.reason !== "not_enough_ability") return;
    if (!this.admitSpeed(actor, profile, true) || !vitals.ok) return;
    const level = Buffer.from(actor.hero.MagicList, "hex"),
      slot = Array.from({ length: 20 }, (_, i) => level[i * 3]).indexOf(26),
      heal = ((slot < 0 ? 0 : level[slot * 3 + 1]! & 7) + 1) * 5 + Math.trunc(actor.hero.Energy / 5);
    try {
      if (!(await actor.spellCost(receiver === actor ? { skill: 26, wear: null, heal } : { skill: 26, wear: null })))
        return;
      if (world.actors.get(actor.id) !== actor || world.actors.get(receiver.id) !== receiver) return;
      if (receiver !== actor && (receiver.hero.Life <= 0 || !(await receiver.healed!(heal)))) return;
      const packet = spellAnimationPacket(26, actor.id, receiver.id, true);
      receiver.send(packet);
      world.equipmentChanged(receiver, packet);
    } finally {
      if (world.actors.get(actor.id) === actor) actor.send(manaRegenerationPacket(actor.hero.Mana, actor.ability ?? 0));
    }
  }
  /** Fire Slash (MaGumSkillDefenseDown, retCalcSkillResistance double): 45% of the time the monster
   * loses 10% defense for 10 s before the hit lands; a repeat renews the timer. */
  private reduceDefense(actor: Actor, monster: Monster) {
    if (this.random() % 100 >= 45) return;
    this.softened.set(monster, this.clock() + 10000);
    monster.viewState = (monster.viewState ?? 0) | 0x40;
    const packet = spellAnimationPacket(55, actor.id, monster.id, true);
    actor.send(packet);
    this.world.equipmentChanged(actor, packet);
  }
  /** Respawn: the new monster object keeps nothing of the Fire Slash defense drop. */
  resetMonster(previous: Monster, next: Monster) {
    this.softened.delete(previous);
    next.viewState = (next.viewState ?? 0) & ~0x40;
  }
  /** Definition of the pet/mount worn in the helper slot, or -1. */
  private helperOf(actor: Actor) {
    return wornHelper(Buffer.from(actor.hero.Inventory, "hex"))?.definition ?? -1;
  }
  /** Combat attributes with the Fire Slash defense reduction (m_Defense - m_Defense*10/100). */
  private targetOf(monster: Monster) {
    if (!this.softened.has(monster)) return monster.attributes;
    const defense = monster.attributes.defense;
    return { ...monster.attributes, defense: defense - Math.trunc((defense * 10) / 100) };
  }
  /** Expired shields send the source 1B cancel to the owner and viewers. */
  tickShields() {
    const now = this.clock();
    for (const [actor, until] of this.blocking)
      if (now >= until || this.world.actors.get(actor.id) !== actor) this.blocking.delete(actor);
    for (const [monster, until] of this.softened)
      if (now >= until) {
        this.softened.delete(monster);
        monster.viewState = (monster.viewState ?? 0) & ~0x40;
        if (this.world.monsters.get(monster.id) === monster && monster.life > 0)
          this.world.monsterEvent(monster, magicCancelPacket(55, monster.id));
      }
    for (const [actor, set] of this.buffs)
      for (const [skill, buff] of set)
        if (now >= buff.until) {
          set.delete(skill);
          if (set.size === 0) this.buffs.delete(actor);
          if (this.world.actors.get(actor.id) !== actor) continue;
          const packet = magicCancelPacket(skill, actor.id);
          actor.send(packet);
          this.world.equipmentChanged(actor, packet);
        }
    for (const [actor, shield] of this.shields)
      if (now >= shield.until) {
        this.shields.delete(actor);
        if (this.world.actors.get(actor.id) !== actor) continue;
        const packet = magicCancelPacket(16, actor.id);
        actor.send(packet);
        this.world.equipmentChanged(actor, packet);
      }
  }
  /** Leaving the world or dying drops the shield without a message. */
  forgetShield(actor: Actor) {
    this.shields.delete(actor);
    this.buffs.delete(actor);
    this.blocking.delete(actor);
  }
  async spell(actor: Actor, skillId: number, target: number) {
    const world = this.world;
    if (
      world.actors.get(actor.id) !== actor ||
      actor.hero.Life <= 0 ||
      !actor.spellCost ||
      !actor.awardExperience ||
      !targetedSpells.has(skillId) ||
      skillId === 16 ||
      skillId === 18 ||
      skillId === 26 ||
      skillId === 27 ||
      skillId === 28
    )
      return;
    world.sync(actor);
    const monster = world.combatTarget(actor, target),
      skill = world.skillDefinition(skillId),
      profile = world.combatProfile(actor);
    if (!monster || !skill || !profile) return;
    const vitals = spellVitals({ ...actor.hero, MagicList: world.magicList(actor) }, actor.ability ?? 0, skill);
    if (!vitals.ok && vitals.reason !== "not_enough_mana" && vitals.reason !== "not_enough_ability") return;
    if (!this.admitSpeed(actor, profile, true) || !vitals.ok) return;
    if (skillId === 51) {
      // Ice Age is a normal gObjAttack with its own multiplier: ammunition and weapon wear as a plain hit.
      try {
        if (!(await actor.spellCost({ skill: 51, wear: null }))) return;
        await this.strike(actor, monster, profile, 51, true);
      } finally {
        if (world.actors.get(actor.id) === actor)
          actor.send(manaRegenerationPacket(actor.hero.Mana, actor.ability ?? 0));
      }
      return;
    }
    const success =
        skillId === 7
          ? coldEffect(monster.attributes.resistances[0]!, world.monsterColdActive(monster), this.random)
          : skillId === 1
            ? poisonEffect(monster.attributes.resistances[1]!, world.monsterPoisonActive(monster), this.random)
            : skillId !== 3 || resistanceEffect(monster.attributes.resistances[2]!, this.random),
      physical = physicalSpells.has(skillId) || skillId === 49,
      hit = physical
        ? (({ damage, ...rest }) => ({
            ...rest,
            damage: skillDamage(skillId, damage, actor.hero.Energy, actor.hero.Class),
          }))(resolveNormalHit(profile, actor.hero.cLevel, this.targetOf(monster), this.random, this.buff(actor, 28)))
        : resolveSpellHit(profile, actor.hero.cLevel, skill, this.targetOf(monster), this.random),
      bytes = Buffer.from(actor.hero.Inventory, "hex"),
      right = profile.items[0],
      slot = physical
        ? hit.wearWeapon
          ? normalWearSlot(profile, actor.hero.Class, this.random)
          : null
        : hit.wearWeapon && right && right.definition >= 160 && right.definition < 192
          ? 0
          : null;
    let counters = this.counters.get(actor);
    if (!counters) {
      counters = new Map();
      this.counters.set(actor, counters);
    }
    const keyAt = (at: number) =>
        bytes.subarray(at * 10, at * 10 + 2).toString("hex") +
        bytes.subarray(at * 10 + 3, at * 10 + 10).toString("hex"),
      present = new Set(Array.from({ length: 76 }, (_, at) => keyAt(at)));
    for (const key of counters.keys()) if (!present.has(key)) counters.delete(key);
    const worn = slot === null ? undefined : profile.items[slot],
      key = slot === null ? null : keyAt(slot),
      step =
        key && worn
          ? weaponWearStep(
              worn,
              bytes[slot! * 10 + 2]!,
              counters.get(key) ?? 0,
              physical ? monster.attributes.defense : monster.attributes.magicDefense,
            )
          : null,
      stagger = monsterStaggerRoll(hit.damage, this.random);
    if (!(await actor.spellCost({ skill: skillId, wear: step?.wear ? (slot as 0 | 1) : null }))) return;
    if (key && step) counters.set(key, step.counter);
    try {
      await this.landHit(actor, monster, hit, stagger, skillId, success);
    } finally {
      if (world.actors.get(actor.id) === actor) actor.send(manaRegenerationPacket(actor.hero.Mana, actor.ability ?? 0));
    }
  }
  /** CGDurationMagicRecv + CObjUseSkill::UseSkill(x,y,dir): learned skill, shared speed
   * check, atomic MP/AG cost, then the encrypted 1E notice to the owner and viewers.
   * Damage arrives later through beattack(); this cast never hits anything itself. */
  async cast(actor: Actor, skillId: number, x: number, y: number, direction: number) {
    const world = this.world;
    if (
      world.actors.get(actor.id) !== actor ||
      actor.hero.Life <= 0 ||
      actor.travel ||
      !actor.spellCost ||
      !durationSpells.has(skillId)
    )
      return;
    world.sync(actor);
    const skill = world.skillDefinition(skillId),
      profile = world.combatProfile(actor);
    if (!skill || !profile) return;
    const vitals = spellVitals({ ...actor.hero, MagicList: world.magicList(actor) }, actor.ability ?? 0, skill);
    if (!vitals.ok && vitals.reason !== "not_enough_mana" && vitals.reason !== "not_enough_ability") return;
    if (!this.admitSpeed(actor, profile, true) || !vitals.ok) return;
    try {
      if (!(await actor.spellCost({ skill: skillId, wear: null }))) return;
      if (world.actors.get(actor.id) !== actor || actor.hero.Life <= 0) return;
      this.casts.set(actor, { at: this.clock(), count: 0 });
      const packet = durationCastPacket(skillId, actor.id, x, y, direction);
      actor.send(packet);
      world.equipmentChanged(actor, packet);
    } finally {
      if (world.actors.get(actor.id) === actor) actor.send(manaRegenerationPacket(actor.hero.Mana, actor.ability ?? 0));
    }
  }
  /** CGBeattackRecv for the directional skills: the skill need not match the last cast, but
   * a cast within 8s must exist and each cast accepts five packets. Repeats are cheating. */
  async beattack(actor: Actor, skillId: number, targets: readonly number[]) {
    const world = this.world;
    if (world.actors.get(actor.id) !== actor || actor.hero.Life <= 0 || actor.travel || !actor.combatCost) return;
    if (targets.length < 1 || targets.length > 5) throw Error("Invalid hit target count");
    const skill = world.skillDefinition(skillId),
      magic = world.magicList(actor);
    if (!skill || !Array.from({ length: 20 }, (_, slot) => magic[slot * 3]).includes(skillId)) return;
    if (!skillClassAllowed(skill, actor.hero.Class)) {
      actor.disconnect();
      return;
    }
    const cast = this.casts.get(actor);
    if (!cast || this.clock() - cast.at > 8000 || cast.count > 4) return;
    cast.count++;
    if (!durationSpells.has(skillId)) return;
    if (this.speedSettings.ignorePackets) {
      const state = this.speed.get(actor);
      if (state && state.penalty > 0) {
        state.penalty--;
        return;
      }
    }
    if (new Set(targets).size !== targets.length) {
      log("warn", "multi_attack_detected", { character: actor.hero.Name });
      actor.disconnect();
      return;
    }
    for (const target of targets) {
      if (world.actors.get(actor.id) !== actor || actor.hero.Life <= 0) return;
      world.sync(actor);
      const monster = world.combatTarget(actor, target),
        profile = world.combatProfile(actor);
      if (!monster || !profile || !actor.awardExperience) continue;
      if (skillId === 55) this.reduceDefense(actor, monster);
      if (skillId === 24 || meleeDurationSpells.has(skillId)) {
        await this.strike(actor, monster, profile, skillId === 24 ? undefined : skillId);
        continue;
      }
      const hit = resolveSpellHit(profile, actor.hero.cLevel, skill, this.targetOf(monster), this.random),
        bytes = Buffer.from(actor.hero.Inventory, "hex"),
        right = profile.items[0],
        slot = hit.wearWeapon && right && right.definition >= 160 && right.definition < 192 ? 0 : null;
      let counters = this.counters.get(actor);
      if (!counters) {
        counters = new Map();
        this.counters.set(actor, counters);
      }
      const keyAt = (at: number) =>
          bytes.subarray(at * 10, at * 10 + 2).toString("hex") +
          bytes.subarray(at * 10 + 3, at * 10 + 10).toString("hex"),
        present = new Set(Array.from({ length: 76 }, (_, at) => keyAt(at)));
      for (const key of counters.keys()) if (!present.has(key)) counters.delete(key);
      const key = slot === null ? null : keyAt(slot),
        step =
          key && right
            ? weaponWearStep(right, bytes[2]!, counters.get(key) ?? 0, monster.attributes.magicDefense)
            : null,
        stagger = monsterStaggerRoll(hit.damage, this.random);
      if (step?.wear && !(await actor.combatCost({ ammo: false, wear: 0 }))) continue;
      if (key && step) counters.set(key, step.counter);
      await this.landHit(actor, monster, hit, stagger);
    }
  }
  /** UserPk gObjLifeCheck records positive poison damage before the send-type1
   * branch, whose GCDamageSend overload emits nothing for monster targets. */
  poisonDamage(monster: Monster, attacker: Actor, damage: number) {
    if (
      this.world.monsters.get(monster.id) !== monster ||
      monster.life <= 0 ||
      this.world.actors.get(attacker.id) !== attacker ||
      damage <= 0
    )
      return;
    let ledger = this.hits.get(monster);
    if (!ledger) {
      ledger = new MonsterContributions(monster, (a) => this.world.actors.get(a.id) === a);
      this.hits.set(monster, ledger);
    }
    ledger.hit(attacker, damage, this.clock());
  }
  private async landHit(
    actor: Actor,
    monster: Monster,
    hit: NormalHit,
    stagger: boolean,
    spell?: number,
    success = true,
  ) {
    const world = this.world,
      target = monster.id;
    // A shot accepted before a DB wait may find its target already killed.
    // Its committed ammo cost stays spent, but it cannot hit a replacement ID.
    if (
      world.actors.get(actor.id) !== actor ||
      world.monsters.get(target) !== monster ||
      monster.life <= 0 ||
      !actor.awardExperience
    )
      return;
    // Source SWORD1..5 queue the 150ms message2 before accuracy and without resistance.
    if ((spell === 3 && success) || (spell !== undefined && physicalSpells.has(spell)))
      world.monsterKnockback(monster, actor);
    // Another committed cast may have installed cold during the DB wait.
    // Keep its counter; this cast still deals damage but cannot refresh it.
    if (spell === 7 && success) success = world.monsterCold(monster, actor);
    // Same rule for Poison: a counter installed during the wait is never refreshed.
    if (spell === 1 && success) success = world.monsterPoison(monster, actor);
    const animation = () => {
      if (spell !== undefined) {
        const packet = spellAnimationPacket(spell, actor.id, target, success);
        actor.send(packet);
        world.equipmentChanged(actor, packet);
      }
    };
    // Ice Age: the hold is committed with the durable cost and counts every landed (non-miss) hit.
    if (spell === 51 && success) success = world.monsterHarden(monster, actor);
    // Accuracy misses return before attacked0 and the later m_Rest=0 assignment.
    if (hit.flags === 0x20) {
      actor.send(damagePacket(target, 0, hit.flags));
      animation();
      return;
    }
    world.monsterAttacked(monster, actor);
    world.monsterHardenHit(monster);
    actor.rest = undefined;
    animation();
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
    // Source HP may reach0 before queuing4, but Live stays true until LifeCheck.
    // Queue while the runtime's alive guard still admits this same incarnation.
    if (stagger) world.monsterStagger(monster);
    monster.life = Math.max(0, monster.life - hit.damage);
    if (monster.life > 0) {
      actor.send(damagePacket(target, hit.damage, hit.flags));
      return;
    }
    this.deaths.set(monster, this.clock());
    world.monsterEvent(monster, deathPacket(target));
    // Source prunes actual current positions before division, not route endpoints.
    for (const a of world.actors.values()) world.sync(a);
    const contributors = ledger.eligible(this.clock()),
      ruleAt = (member: Actor) => ({
        level: member.hero.cLevel,
        resets: member.resets ?? 0,
        map: member.hero.MapNumber,
        x: member.hero.MapPosX,
        y: member.hero.MapPosY,
      }),
      // DynamicExpSystem replaces the rate; the VIP and ExpSystem map bonuses are added on top of it.
      baseFor = (member: Actor) => world.experienceRules.baseRate(world.gameplay.experienceRate, ruleAt(member)),
      bonusFor = (member: Actor) =>
        (vipActive(member.vipUntil) ? world.gameplay.vipBonusExperience : 0) +
        world.experienceRules.mapBonus(ruleAt(member)) +
        world.events.expBonus +
        (world.parties.book.partyOf(member) ? world.events.partyBonus : 0);
    const party = world.parties.book.partyOf(actor),
      near = party
        ? world.parties.book.members(party).filter((m) => {
            if (world.actors.get(m.id) !== m || m.hero.MapNumber !== monster.map) return false;
            const dx = m.hero.MapPosX - monster.x,
              dy = m.hero.MapPosY - monster.y;
            return dx === 0 && dy === 0 ? true : Math.trunc(Math.sqrt(Math.fround(dx * dx + dy * dy))) < 10;
          })
        : [];
    // gObjExpParty: a kill by a party member is shared by the whole party near the monster instead of the
    // damage division (map 9 stays event-owned and uses the division below).
    const shared =
      party && monster.map !== 9 && near.length > 0
        ? partyExperience(
            near.map((m) => ({ level: m.hero.cLevel, heroClass: m.hero.Class, map: m.hero.MapNumber })),
            actor.hero.cLevel,
            monster.attributes.level,
            baseFor(actor),
            this.random,
            world.gameplay.partyExperience,
            near.map((m) => Math.min(100000, baseFor(m) + bonusFor(m))),
          )
        : null;
    const toAward = (row: { actor: Actor }, experience: number) => ({
      actor: row.actor,
      award: {
        target,
        ...(spell !== undefined && row.actor === actor ? { preserveMana: true } : {}),
        damage: row.actor === actor ? hit.damage : 0,
        experience,
      },
    });
    // The VIP bonus raises a player's own experience; the monster's money keeps the plain rate.
    const baseExperience = new Map<Actor, number>();
    const awards = (
      shared
        ? near.map((m, i) => toAward({ actor: m }, shared.experiences[i]!))
        : contributors.map((row) => {
            const parts = monsterExperienceOf(
              row.actor.hero.cLevel,
              monster.attributes.level,
              monster.map,
              row.damage,
              monster.maxLife,
              baseFor(row.actor),
              this.random,
              bonusFor(row.actor),
            );
            baseExperience.set(row.actor, parts.base);
            return toAward(row, parts.experience);
          })
    ).filter(({ award }) => award.experience > 0);
    const money = shared
      ? shared.money
      : monsterDropMoney(awards.map((row) => baseExperience.get(row.actor) ?? row.award.experience));
    let finish = () => {};
    const ready = new Promise<void>((resolve) => {
        finish = resolve;
      }),
      deliveries: Promise<unknown>[] = [];
    world.monsterDied(monster, actor, contributors, money, ready);
    // Never await a different actor's queue here. The delayed drop owner observes
    // their settlement outside its ground FIFO, after all EXP amounts froze.
    try {
      for (const row of awards)
        if (row.actor !== actor) {
          const queued = row.actor.awardExperience?.(row.award, false);
          if (queued) {
            deliveries.push(queued);
            void queued.catch(() => row.actor.disconnect());
          }
        }
      const own = awards.find((row) => row.actor === actor);
      if (own) {
        const queued = actor.awardExperience(own.award, true);
        if (queued) deliveries.push(queued);
        await queued;
      }
    } finally {
      void Promise.allSettled(deliveries).then(finish);
      this.hits.delete(monster);
    }
  }
}
