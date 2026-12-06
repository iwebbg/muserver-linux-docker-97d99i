import { EventManager } from "./event-manager.ts";
import { readEventSettings } from "./config/events.ts";
import type { ItemDropRule } from "./config/item-drops.ts";
import type { ExcellentOptionRange } from "./monster-drop.ts";
import { withWeaponSkills } from "./weapon-skills.ts";
import { MonsterPoison } from "./monster-poison.ts";
import { MonsterCold } from "./monster-cold.ts";
import { MonsterHarden } from "./monster-harden.ts";
import { GroundWorld } from "./ground.ts";
import { RestRecovery } from "./rest-recovery.ts";
import { WingWear } from "./wing-wear.ts";
import { readMessagesSync, type Messages } from "./config/messages.ts";
import { commandNotice } from "./vault-command.ts";
import { WingRegeneration } from "./wing-regeneration.ts";
import { PotionRecovery } from "./potion-recovery.ts";
import type { PotionFill } from "./potion.ts";
import { maximumAbility, ManaRegeneration } from "./mana-regeneration.ts";
import { readManaRegenerationSettings, type ManaRegenerationSettings } from "./config/mana-regeneration.ts";
import { readSkillDefinitions, type SkillDefinition } from "./skills/definitions.ts";
import { MonsterRewards } from "./monster-rewards.ts";
import { readAttackSpeedSettings } from "./config/attack-speed.ts";
import { readMonsterDropSettings, type MonsterDropSettings } from "./config/monster-drops.ts";
import type { MonsterDefinition } from "./monsters.ts";
import { playerRespawnDue, playerRespawnPosition, type RespawnPosition } from "./player-respawn.ts";
import { readMonsterCombatSettings, type MonsterCombatSettings } from "./config/monster-combat.ts";
import { monsterAttackRange, monsterLineClear } from "./monster-ai.ts";
import type { ReceivedHit } from "./monster-combat.ts";
import { MonsterRespawn, monsterRespawnDue } from "./monster-respawn.ts";
import { PveCombat, type CombatCost, type ExperienceAward, type SpellCost } from "./pve-combat.ts";
import { deriveCombatProfile, type CombatProfile } from "./combat-profile.ts";
import { readCombatSettings, type CombatSettings } from "./config/combat.ts";
import { readItemDefinitions, type ItemDefinition } from "./items/definitions.ts";
import { readSimulationSettings } from "./config/simulation.ts";
import { MonsterMotion } from "./monster-motion.ts";
import { readMonsterSettings, type MonsterSettings } from "./config/monsters.ts";
import { readMonsterResources, spawnMonsters, monsterPacket, type Monster, type MonsterSpawn } from "./monsters.ts";
import { pkLevelPacket } from "./pk-clear.ts";
import { readManaShieldSettings, type ManaShieldSettings } from "./mana-shield.ts";
import type { ZenDropRule } from "./config/zen-drops.ts";
import { ExperienceRules } from "./config/experience.ts";
import { readGameplaySettings, type GameplaySettings } from "./config/gameplay.ts";
import { merchantsFromSpawns, merchantPacket, type Merchant } from "./merchants.ts";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { appearance, type Hero } from "./character-packets.ts";
import { manaRegenerationPacket } from "./mana-regeneration.ts";
import { spellVitals } from "./spell-cost.ts";
import { PartyService } from "./party-service.ts";
import { TradeService, type TradeSettlement } from "./trade-service.ts";
import { readGates, gateDestination, gateRequiredLevel, type Gate } from "./gates.ts";
export interface Actor {
  id: number;
  hero: Hero;
  account: string;
  epoch: string;
  revision: number;
  visible: Set<number>;
  send: (packet: Buffer) => void;
  disconnect: () => void;
  /** Character.VipExpirationTime (epoch seconds) while the VIP is bought, else 0; compared with the clock at use. */
  vipUntil?: number;
  /** Character.Resets at entry (a reset closes the actor), for the dynamic experience rate. */
  resets?: number;
  grandResets?: number;
  /** The spouse's name ("" = not married); a marriage updates both live actors. */
  marryName?: string;
  /** The owning connection's inventory fence, so a marriage can charge both players. */
  inventoryFence?: { revision: number };
  rest?: 108 | 109 | 110;
  viewState?: number;
  restCount?: number;
  restRecovery?: () => Promise<void> | void;
  /** Satan (3) or Dinorant (1) Life cost of one hit, committed before the damage lands. */
  helperCost?: (cost: 1 | 3) => Promise<boolean>;
  /** Life added by a party member's Heal, committed on this connection's own character. */
  healed?: (heal: number) => Promise<boolean>;
  /** One durability point of the worn wing, committed on this connection's own character. */
  wingWear?: () => Promise<void> | void;
  /** Trade settlement of the connection that owns this actor (the second ready flag runs it). */
  tradeSettle?: (settlement: TradeSettlement) => Promise<1 | 2>;
  /** This connection's lease and fences for a trade settlement. */
  tradeLease?: () => {
    account: string;
    owner: string;
    connection: string;
    token: string;
    name: string;
    epoch: string;
    revision: number;
    inventoryHash: string;
  };
  /** Adopts the durable result of a settled trade (inventory, zen, revision). */
  tradeApply?: (side: { Inventory: string; Money: number; revision: number }) => void;
  potionFill?: PotionFill;
  recoverPotion?: () => Promise<void> | void;
  ability?: number;
  regenerateMana?: () => Promise<void> | void;
  respawn?: () => Promise<void> | void;
  monsterAttack?: (monster: Monster) => Promise<void> | void;
  receivedDamage?: (hit: ReceivedHit) => Promise<boolean>;
  spellCost?: (cost: SpellCost) => Promise<boolean>;
  combatCost?: (cost: CombatCost) => Promise<boolean>;
  awardExperience?: (award: ExperienceAward, immediate: boolean) => Promise<void> | void;
  /** Interface in use (NPC dialog, vault, ...): the source refuses party requests while m_IfState.use. */
  busy?: () => boolean;
  /** Source RegenOk: set by a gate reply until the client acknowledges with F3/12. */
  travel?: boolean;
}
type Cell = { x: number; y: number; direction: number };
type Route = { nodes: Cell[]; virtualAt: number; stepAt: number; index: number };
const directions = [
  [-1, -1],
  [0, -1],
  [1, -1],
  [1, 0],
  [1, 1],
  [0, 1],
  [-1, 1],
  [-1, 0],
] as const;
export class World {
  readonly ground: GroundWorld;
  readonly monsterCombat: MonsterCombatSettings;
  readonly gameplay: GameplaySettings;
  /** Common.ini AllowKillersToUseShops: a murderer (PK level 5+) may talk to merchants (shops and vaults). */
  allowKillersToUseShops = false;
  /** Common.ini [Other] DecreaseElfArrows: 0 stops Elf bow attacks from spending arrows. */
  decreaseElfArrows = true;
  /** Common.ini [ManaShield] formula settings. */
  manaShield: ManaShieldSettings = readManaShieldSettings();
  /** ZenDropSystem rows (operator JSON); none by default. */
  zenDrops: readonly ZenDropRule[] = [];
  itemDrops: readonly ItemDropRule[] = [];
  events = new EventManager(readEventSettings());
  excellentOptions: ExcellentOptionRange | undefined;
  /** Dynamic / map-bonus experience tables (operator JSON); defaults to none. */
  experienceRules = new ExperienceRules();
  private messages?: Messages;
  readonly combat: PveCombat;
  readonly parties: PartyService;
  readonly trades: TradeService;
  /** Durable settlement of an agreed trade; installed by the socket owner. */
  tradeSettle?: (settlement: TradeSettlement) => Promise<1 | 2>;
  private partyLifeAt = 0;
  private readonly skillDefinitions: ReadonlyMap<number, SkillDefinition>;
  private monsterRewards: MonsterRewards | undefined;
  readonly actors = new Map<number, Actor>();
  private readonly terrain: Map<number, Buffer>;
  readonly monsters = new Map<number, Monster>();
  readonly unplacedMonsterSpawns: MonsterSpawn[] = [];
  readonly merchants = new Map<number, Merchant>();
  private gates: ReadonlyMap<number, Readonly<Gate>> = new Map();
  gateRandom: () => number = () => Math.floor(Math.random() * 32768);
  private readonly monsterViews = new Map<Actor, Set<number>>();
  private readonly merchantViews = new Map<Actor, Set<number>>();
  private readonly restRecovery: RestRecovery;
  private readonly wingWear: WingWear;
  private readonly wingRegeneration: WingRegeneration;
  private readonly potionRecovery: PotionRecovery;
  private readonly manaRegeneration: ManaRegeneration | undefined;
  private readonly lethalPending = new WeakSet<Actor>();
  private readonly playerDeaths = new WeakMap<Actor, number>();
  private readonly respawning = new WeakSet<Actor>();
  private readonly respawnRandom: () => number;
  private readonly routes = new Map<Actor, Route>();
  private readonly clock: () => number;
  private readonly monsterMotion: MonsterMotion;
  private readonly cold: MonsterCold;
  private readonly harden = new MonsterHarden();
  private readonly poison: MonsterPoison;
  private readonly monsterRespawn: MonsterRespawn;
  private readonly itemDefinitions: ReadonlyMap<number, Readonly<ItemDefinition>>;
  private readonly combatSettings: CombatSettings;
  private readonly combatProfiles = new WeakMap<Actor, { signature: string; profile: CombatProfile | null }>();
  constructor(
    terrain: Map<number, Buffer>,
    clock = () => performance.now(),
    gameplay = readGameplaySettings(),
    simulation = readSimulationSettings(),
    random = Math.random,
    items: ReadonlyMap<number, Readonly<ItemDefinition>> = new Map(),
    combatSettings = readCombatSettings(),
    combatRandom?: () => number,
    respawnRandom?: () => number,
    monsterCombat: MonsterCombatSettings = readMonsterCombatSettings(),
    manaRegeneration?: ManaRegenerationSettings,
    skills: ReadonlyMap<number, SkillDefinition> = new Map(),
    attackSpeed = readAttackSpeedSettings(),
  ) {
    // World.load supplies validated runtime settings; raw simulation worlds
    // can omit this independent lifecycle component.
    this.skillDefinitions = skills;
    this.ground = new GroundWorld(this, clock);
    const lifecycleAt = clock();
    this.cold = new MonsterCold(lifecycleAt);
    this.poison = new MonsterPoison(lifecycleAt);
    this.manaRegeneration = manaRegeneration ? new ManaRegeneration(manaRegeneration, lifecycleAt) : undefined;
    this.potionRecovery = new PotionRecovery(lifecycleAt);
    this.restRecovery = new RestRecovery(lifecycleAt);
    this.wingWear = new WingWear(lifecycleAt);
    this.wingRegeneration = new WingRegeneration(lifecycleAt);
    this.monsterCombat = monsterCombat;
    this.respawnRandom = respawnRandom ?? (() => Math.floor(Math.random() * 32768));
    this.combat = new PveCombat(this, clock, combatRandom, attackSpeed);
    this.parties = new PartyService(
      {
        actors: this.actors,
        near: (a, b) => this.visible(a, b),
        sync: (a) => this.sync(a),
        busy: (a) => this.trades.has(a),
      },
      clock,
    );
    this.trades = new TradeService(
      {
        actors: this.actors,
        near: (a, b) => this.visible(a, b),
        sync: (a) => this.sync(a),
        busy: (a) => a.busy?.() === true || this.parties.hasPending(a),
        item: (a, slot) => {
          if (!Number.isInteger(slot) || slot < 12 || slot > 75) return null;
          const bytes = Buffer.from(a.hero.Inventory, "hex").subarray(slot * 10, slot * 10 + 10);
          if (bytes.length !== 10 || (bytes[0] === 255 && (bytes[7]! & 128) !== 0)) return null;
          const definition = this.itemDefinitions.get(bytes[0]! | ((bytes[7]! & 128) << 1));
          return definition ? { bytes: Buffer.from(bytes), width: definition.width, height: definition.height } : null;
        },
        tradeAllowed: (map) => !this.gameplay.tradeDisabledMaps.includes(map),
        tradeDenied: (actor, map) => {
          // Messages.ini MSG264..273 name Lorencia, Dungeon, Devias, Noria, Lost Tower, Exile, Stadium, Atlans, Tarkan, Icarus.
          const id = map >= 0 && map <= 8 ? 264 + map : map === 10 ? 273 : 0;
          if (id) actor.send(commandNotice((this.messages ??= readMessagesSync()).text(id)));
        },
        settle: (settlement) =>
          this.tradeSettle
            ? this.tradeSettle(settlement)
            : (settlement.a.actor.tradeSettle?.(settlement) ?? Promise.resolve(2)),
      },
      clock,
    );
    this.itemDefinitions = items;
    this.combatSettings = combatSettings;
    this.gameplay = gameplay;
    this.clock = clock;
    this.terrain = terrain;
    this.monsterMotion = new MonsterMotion(
      terrain,
      simulation,
      clock,
      random,
      (m, target, direction) => {
        this.refresh();
        const packet = Buffer.from([0xc1, 8, 0x10, m.id >>> 8, m.id & 255, target.x, target.y, direction << 4]);
        for (const actor of this.actors.values()) if (this.monsterViews.get(actor)?.has(m.id)) actor.send(packet);
      },
      undefined,
      this.actors,
      (map) =>
        [...this.actors.values()]
          .filter((a) => a.hero.MapNumber === map && a.hero.Life > 0)
          .map((a) => {
            const cell = this.routes.get(a)?.nodes.at(-1);
            return (cell?.x ?? a.hero.MapPosX) + (cell?.y ?? a.hero.MapPosY) * 256;
          }),
      (m) => this.monsterEvent(m, Buffer.from([0xc1, 7, 0x11, m.id >>> 8, m.id & 255, m.x, m.y])),
      (m, target) => this.combat.scheduleMonsterAttack(m, target),
      (m, killer) => this.monsterRewards?.dispatch(m, killer),
      (m) => this.cold.active(m),
      (m) => this.harden.active(m),
    );
    this.monsterRespawn = new MonsterRespawn(
      {
        monsters: this.monsters,
        deaths: this.combat.deaths,
        clock,
        canPlace: (map, x, y, fixed) => this.valid(map, x, y) && (fixed || !(this.terrain.get(map)![y * 256 + x]! & 1)),
        availableMap: (map) => this.terrain.has(map),
        removeView: (monster) => {
          for (const [actor, view] of this.monsterViews)
            if (view.delete(monster.id))
              actor.send(Buffer.from([0xc1, 6, 0x14, 1, monster.id >>> 8, monster.id & 255]));
        },
        held: (monster) => this.monsterRewards?.held(monster) ?? false,
        created: (previous, monster) => this.monsterReplaced(previous, monster),
      },
      respawnRandom,
    );
  }
  static async load(
    directory: string,
    mapsDirectory?: string,
    gameplay = readGameplaySettings(),
    monsterSettings = readMonsterSettings(),
    monstersDirectory = "/config/monsters",
    simulation = readSimulationSettings(),
    itemsDirectory = "config/items",
    combatSettings = readCombatSettings(),
    monsterCombat = readMonsterCombatSettings(),
    manaRegeneration = readManaRegenerationSettings(),
    monsterDrops = readMonsterDropSettings(),
    skillsDirectory = "config/skills",
    attackSpeed = readAttackSpeedSettings(),
    gatesDirectory = "config/gates",
  ) {
    const maps = new Map<number, Buffer>();
    for (let map = 0; map < 12; map++) {
      try {
        const data = await readFile(resolve(mapsDirectory ?? directory, `Terrain${map + 1}.att`));
        if (data.length !== 65539 || data[1] !== 255 || data[2] !== 255) throw Error("Invalid terrain");
        maps.set(map, Buffer.from(data.subarray(3)));
      } catch (error) {
        if (map === 0) throw error;
      }
    }
    const world = new World(
      maps,
      undefined,
      gameplay,
      simulation,
      undefined,
      await readItemDefinitions(itemsDirectory),
      combatSettings,
      undefined,
      undefined,
      monsterCombat,
      manaRegeneration,
      await readSkillDefinitions(skillsDirectory),
      attackSpeed,
    );
    const resources = await readMonsterResources(monstersDirectory);
    for (const merchant of merchantsFromSpawns(resources.spawns)) world.merchants.set(merchant.id, merchant);
    if (monsterSettings.enabled) {
      for (const monster of spawnMonsters(
        resources,
        monsterSettings,
        (map, x, y, fixed) => world.valid(map, x, y) && (fixed || (maps.get(map)![y * 256 + x]! & 1) === 0),
        (map) => maps.has(map),
        Math.random,
        (spawn) => world.unplacedMonsterSpawns.push(spawn),
      ))
        world.monsters.set(monster.id, monster);
    }
    world.monsterReload = { directory: monstersDirectory, settings: monsterSettings };
    world.enableMonsterDrops(resources.definitions, monsterDrops);
    world.enableGates(await readGates(gatesDirectory));
    return world;
  }
  private monsterReplaced(previous: Monster, monster: Monster) {
    this.cold.reset(previous, monster);
    this.harden.reset(previous, monster);
    this.combat.resetMonster(previous, monster);
    this.poison.reset(previous, monster);
    this.monsterMotion.respawn(previous, monster);
    this.monsterRewards?.respawn(previous, monster);
  }
  /** Where /reload reads the monster tables again (set by load). */
  /** /reload 3: re-reads the item drop, Zen drop and experience tables (set by main). */
  reloadTables?: () => Promise<void>;
  monsterReload?: { directory: string; settings: MonsterSettings };
  /** /reload 1: reads Monster.json and Spawns.json again and replaces the whole monster population with fresh
   * objects (full life, spawn position). A table that fails validation throws before anything changes. Viewers
   * get the usual delete packet and see the new monsters on the next refresh. NPC shops/vault, the kill-reward
   * tables built at start-up and monsters in a world without MU_MONSTERS_ENABLED keep their start-up state.
   * Returns the number of monsters now alive in the world. */
  async reloadMonsters() {
    const reload = this.monsterReload;
    if (!reload?.settings.enabled) throw Error("Monsters are not enabled");
    const resources = await readMonsterResources(reload.directory),
      unplaced: MonsterSpawn[] = [],
      fresh = spawnMonsters(
        resources,
        reload.settings,
        (map, x, y, fixed) => this.valid(map, x, y) && (fixed || (this.terrain.get(map)![y * 256 + x]! & 1) === 0),
        (map) => this.terrain.has(map),
        Math.random,
        (spawn) => unplaced.push(spawn),
      ),
      previous = new Map(this.monsters);
    for (const [actor, view] of this.monsterViews)
      for (const id of [...view])
        if (previous.has(id)) {
          view.delete(id);
          actor.send(Buffer.from([0xc1, 6, 0x14, 1, id >>> 8, id & 255]));
        }
    this.monsters.clear();
    this.unplacedMonsterSpawns.length = 0;
    this.unplacedMonsterSpawns.push(...unplaced);
    for (const monster of fresh) {
      this.monsters.set(monster.id, monster);
      const old = previous.get(monster.id);
      if (old) this.monsterReplaced(old, monster);
    }
    this.refresh();
    return fresh.length;
  }
  enableMonsterDrops(
    definitions: ReadonlyMap<number, MonsterDefinition>,
    settings: MonsterDropSettings,
    random?: () => number,
  ) {
    if (this.monsterRewards) throw Error("Monster rewards already initialized");
    if (settings.enabled) this.monsterRewards = new MonsterRewards(this, definitions, settings, random);
  }
  skillDefinition(id: number) {
    return this.skillDefinitions.get(id);
  }
  dropDefinitions() {
    return this.itemDefinitions;
  }
  scheduleMonsterDeath(monster: Monster, killer: Actor) {
    return this.monsterMotion.death(monster, killer, this.combat.deaths.get(monster) ?? this.clock());
  }
  monsterDied(
    monster: Monster,
    killer: Actor,
    contributors: readonly { actor: Actor; damage: number }[],
    money: number,
    ready: Promise<void>,
  ) {
    this.monsterRewards?.killed(monster, killer, contributors, money, ready);
  }
  combatProfile(actor: Actor): CombatProfile | null {
    if (this.actors.get(actor.id) !== actor) throw Error("Stale combat actor");
    const h = actor.hero,
      signature = [h.Class, h.cLevel, h.Strength, h.Dexterity, h.Energy, h.Inventory].join(":");
    const cached = this.combatProfiles.get(actor);
    if (cached?.signature === signature) return cached.profile;
    const profile = deriveCombatProfile(h, this.itemDefinitions, this.combatSettings);
    this.combatProfiles.set(actor, { signature, profile });
    return profile;
  }
  safe(actor: Actor) {
    const h = actor.hero;
    return Boolean(this.terrain.get(h.MapNumber)?.[h.MapPosX + h.MapPosY * 256]! & 1);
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
    actor.ability ??= Math.trunc(maximumAbility(actor.hero) / 2);
    this.actors.set(actor.id, actor);
    this.combatProfile(actor);
    this.routes.set(actor, {
      nodes: [{ x: actor.hero.MapPosX, y: actor.hero.MapPosY, direction: actor.hero.MapDir }],
      virtualAt: this.clock(),
      stepAt: this.clock(),
      index: 0,
    });
    this.refresh();
  }
  remove(actor: Actor) {
    if (this.actors.get(actor.id) === actor) {
      this.sync(actor);
      this.ground.forget(actor);
      this.routes.delete(actor);
      this.combatProfiles.delete(actor);
      this.combat.forgetShield(actor);
      this.parties.forget(actor);
      this.trades.forget(actor);
      this.merchantViews.delete(actor);
      this.monsterViews.delete(actor);
      this.actors.delete(actor.id);
      this.refresh();
    }
  }
  private visible(a: Actor, b: Actor) {
    return (
      a !== b &&
      !a.travel &&
      !b.travel &&
      a.hero.MapNumber === b.hero.MapNumber &&
      Math.abs(a.hero.MapPosX - b.hero.MapPosX) <= 15 &&
      Math.abs(a.hero.MapPosY - b.hero.MapPosY) <= 15
    );
  }
  combatTarget(actor: Actor, id: number) {
    const monster = this.monsters.get(id),
      h = actor.hero;
    if (actor.travel) return null;
    if (
      !monster ||
      monster.life <= 0 ||
      !this.monsterViews.get(actor)?.has(id) ||
      monster.map !== h.MapNumber ||
      monster.map === 9 ||
      (monster.definition >= 100 && monster.definition <= 110)
    )
      return null;
    const terrain = this.terrain.get(monster.map);
    // Authoritative safe/wall checks apply even when source hack detection was
    // configured to merely log invalid-area packets. No invented melee radius.
    if (!terrain || terrain[h.MapPosY * 256 + h.MapPosX]! & 13 || terrain[monster.y * 256 + monster.x]! & 13)
      return null;
    return monster;
  }
  monsterAttacked(monster: Monster, attacker: Actor) {
    if (this.monsters.get(monster.id) === monster && this.actors.get(attacker.id) === attacker)
      this.monsterMotion.attacked(monster, attacker);
  }
  monsterKnockback(monster: Monster, attacker: Actor) {
    if (
      this.monsters.get(monster.id) !== monster ||
      this.actors.get(attacker.id) !== attacker ||
      attacker.hero.Life <= 0 ||
      attacker.hero.MapNumber !== monster.map
    )
      return false;
    return this.monsterMotion.knockback(monster, attacker);
  }
  monsterColdActive(monster: Monster) {
    return this.monsters.get(monster.id) === monster && this.cold.active(monster);
  }
  /** Commit Ice cold only after durable costs and final identity checks. */
  monsterCold(monster: Monster, attacker: Actor) {
    if (
      this.monsters.get(monster.id) !== monster ||
      this.actors.get(attacker.id) !== attacker ||
      attacker.hero.Life <= 0 ||
      attacker.hero.MapNumber !== monster.map
    )
      return false;
    const applied = this.cold.apply(monster);
    if (applied) this.poison.attribute(monster, attacker);
    return applied;
  }
  monsterHardenActive(monster: Monster) {
    return this.monsters.get(monster.id) === monster && this.harden.active(monster);
  }
  /** Commit the Ice Age hold only after durable costs and final identity checks. */
  monsterHarden(monster: Monster, attacker: Actor) {
    if (
      this.monsters.get(monster.id) !== monster ||
      this.actors.get(attacker.id) !== attacker ||
      attacker.hero.Life <= 0 ||
      attacker.hero.MapNumber !== monster.map
    )
      return false;
    return this.harden.apply(monster, this.clock());
  }
  monsterHardenHit(monster: Monster) {
    if (this.monsters.get(monster.id) === monster)
      this.harden.hit(monster, (m, packet) => this.monsterEvent(m, packet));
  }
  monsterPoisonActive(monster: Monster) {
    return this.monsters.get(monster.id) === monster && this.poison.active(monster);
  }
  /** Commit Poison1 only after durable costs and final identity checks. */
  monsterPoison(monster: Monster, attacker: Actor) {
    if (
      this.monsters.get(monster.id) !== monster ||
      this.actors.get(attacker.id) !== attacker ||
      attacker.hero.Life <= 0 ||
      attacker.hero.MapNumber !== monster.map
    )
      return false;
    return this.poison.apply(monster, attacker);
  }
  monsterStagger(monster: Monster) {
    if (this.monsters.get(monster.id) === monster) this.monsterMotion.stagger(monster);
  }
  monsterAttackTarget(monster: Monster, actor: Actor) {
    if (
      this.actors.get(actor.id) !== actor ||
      this.monsters.get(monster.id) !== monster ||
      actor.hero.Life <= 0 ||
      actor.hero.CtlCode & 8 ||
      this.combatTarget(actor, monster.id) !== monster
    )
      return false;
    const h = actor.hero,
      terrain = this.terrain.get(monster.map)!;
    return (
      Math.floor(Math.hypot(monster.x - h.MapPosX, monster.y - h.MapPosY)) <= monsterAttackRange(monster) &&
      monsterLineClear(terrain, monster, { x: h.MapPosX, y: h.MapPosY })
    );
  }
  /** Stored MagicList plus the skills granted by worn weapons (see weapon-skills.ts). */
  magicList(actor: Actor) {
    return this.heroMagic(actor.hero);
  }
  heroMagic(hero: Actor["hero"]) {
    return withWeaponSkills(
      Buffer.from(hero.Inventory, "hex"),
      Buffer.from(hero.MagicList, "hex"),
      this.itemDefinitions,
      this.skillDefinitions,
      hero.Class,
    );
  }
  itemDefinition(id: number) {
    return this.itemDefinitions.get(id);
  }
  respawnPosition(actor: Actor): RespawnPosition | null {
    const at = this.playerDeaths.get(actor);
    if (
      this.actors.get(actor.id) !== actor ||
      actor.hero.Life !== 0 ||
      at === undefined ||
      !playerRespawnDue(this.clock(), at)
    )
      return null;
    const h = actor.hero;
    return playerRespawnPosition(h.MapNumber, h.MapPosX, h.MapPosY, h.MapDir, this.terrain, this.respawnRandom);
  }
  /** A walkable Lorencia town position (the Anti-AFK warp target). */
  townPosition(): RespawnPosition | null {
    return playerRespawnPosition(0, 0, 0, 0, this.terrain, this.respawnRandom);
  }
  playerRevived(actor: Actor, hero: Hero, revision: number, packet: Buffer) {
    if (
      this.actors.get(actor.id) !== actor ||
      hero.Life <= 0 ||
      !this.valid(hero.MapNumber, hero.MapPosX, hero.MapPosY)
    )
      throw Error("Invalid player revival");
    for (const other of this.actors.values())
      if (other.visible.delete(actor.id)) other.send(Buffer.from([0xc1, 6, 0x14, 1, actor.id >>> 8, actor.id & 255]));
    this.ground.forget(actor);
    actor.hero = hero;
    actor.rest = undefined;
    actor.viewState = 0;
    actor.revision = revision;
    actor.visible.clear();
    this.monsterViews.delete(actor);
    this.merchantViews.delete(actor);
    this.combatProfiles.delete(actor);
    this.playerDeaths.delete(actor);
    this.routes.set(actor, {
      nodes: [{ x: hero.MapPosX, y: hero.MapPosY, direction: hero.MapDir }],
      virtualAt: this.clock(),
      stepAt: this.clock(),
      index: 0,
    });
    actor.send(packet);
    this.refresh();
  }
  playerDied(actor: Actor) {
    if (this.playerDeaths.has(actor)) return;
    actor.rest = undefined;
    this.combat.forgetShield(actor);
    this.trades.forget(actor);
    this.playerDeaths.set(actor, this.clock());
    this.sync(actor);
    this.routes.delete(actor);
    const packet = Buffer.from([0xc1, 5, 0x17, actor.id >>> 8, actor.id & 255]);
    actor.send(packet);
    this.equipmentChanged(actor, packet);
  }
  monsterEvent(monster: Monster, packet: Buffer) {
    for (const actor of this.actors.values()) if (this.monsterViews.get(actor)?.has(monster.id)) actor.send(packet);
  }
  merchant(actor: Actor, id: number) {
    this.sync(actor);
    const m = this.merchants.get(id),
      h = actor.hero;
    return m &&
      !actor.travel &&
      h.MapNumber === m.map &&
      (h.PkLevel <= 4 || this.allowKillersToUseShops) &&
      Math.abs(h.MapPosX - m.x) <= 5 &&
      Math.abs(h.MapPosY - m.y) <= 5
      ? m
      : null;
  }
  private refresh() {
    this.ground.refresh(
      [...this.actors.values()].some((a) => a.travel)
        ? new Map([...this.actors].filter(([, a]) => !a.travel))
        : this.actors,
    );
    for (const actor of this.actors.values()) {
      if (actor.travel) continue;
      const nearby = [...this.merchants.values()].filter(
        (m) =>
          m.map === actor.hero.MapNumber &&
          Math.abs(m.x - actor.hero.MapPosX) <= 15 &&
          Math.abs(m.y - actor.hero.MapPosY) <= 15,
      );
      const before = this.merchantViews.get(actor) ?? new Set<number>(),
        after = new Set(nearby.map((m) => m.id));
      for (const id of before) if (!after.has(id)) actor.send(Buffer.from([0xc1, 6, 0x14, 1, id >>> 8, id & 255]));
      const spawned = nearby.filter((m) => !before.has(m.id));
      this.merchantViews.set(actor, after);
      const monsters = [...this.monsters.values()]
          .filter(
            (m) =>
              (m.life > 0 ||
                (this.monsterViews.get(actor)?.has(m.id) &&
                  this.combat.deaths.has(m) &&
                  !monsterRespawnDue(m, this.clock(), this.combat.deaths.get(m)!))) &&
              m.map === actor.hero.MapNumber &&
              Math.abs(m.x - actor.hero.MapPosX) <= 15 &&
              Math.abs(m.y - actor.hero.MapPosY) <= 15,
          )
          .sort((a, b) => a.id - b.id)
          .slice(0, Math.max(0, 400 - nearby.length)),
        oldMonsters = this.monsterViews.get(actor) ?? new Set<number>(),
        nextMonsters = new Set(monsters.map((m) => m.id));
      for (const id of oldMonsters)
        if (!nextMonsters.has(id)) actor.send(Buffer.from([0xc1, 6, 0x14, 1, id >>> 8, id & 255]));
      // Remove both creature kinds before adding either, so a full400-row view
      // cannot briefly overflow when a merchant enters and displaces a monster.
      if (spawned.length) actor.send(merchantPacket(spawned));
      const createdMonsters = monsters.filter((m) => !oldMonsters.has(m.id));
      for (let i = 0; i < createdMonsters.length; i += 255)
        actor.send(monsterPacket(createdMonsters.slice(i, i + 255), (m) => this.monsterMotion.target(m)));
      this.monsterViews.set(actor, nextMonsters);
      const visible = new Set(
        [...this.actors.values()]
          .filter((other) => this.visible(actor, other) && (other.hero.Life > 0 || actor.visible.has(other.id)))
          .map((other) => other.id),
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
          out[at + 4]! |= (other.viewState ?? 0) & 15;
          out.write(h.Name, at + 18, 10, "ascii");
          const target = this.routes.get(other)?.nodes.at(-1);
          out[at + 28] = target?.x ?? h.MapPosX;
          out[at + 29] = target?.y ?? h.MapPosY;
          out[at + 30] = (h.MapDir << 4) | (h.PkLevel & 15);
        });
        actor.send(out);
      }
      actor.visible = visible;
    }
  }
  pkLevel(actor: Actor, level: number) {
    if (this.actors.get(actor.id) !== actor) throw Error("Stale PK actor");
    const packet = pkLevelPacket(actor.id, level);
    actor.hero.PkLevel = level;
    this.broadcast(actor, packet);
  }
  private broadcast(actor: Actor, packet: Buffer) {
    for (const other of this.actors.values()) if (other === actor || this.visible(other, actor)) other.send(packet);
  }
  /** user.cpp:400ms/cardinal,520ms/diagonal. ACK destination is not current XY. */
  holdForLethal(actor: Actor) {
    if (this.lethalPending.has(actor)) throw Error("Concurrent lethal owner");
    this.sync(actor);
    const at = this.clock(),
      route = this.routes.get(actor);
    this.lethalPending.add(actor);
    return () => {
      this.lethalPending.delete(actor);
      if (route && this.routes.get(actor) === route) {
        const paused = Math.max(0, this.clock() - at);
        route.stepAt += paused;
        route.virtualAt += paused;
      }
    };
  }
  sync(actor: Actor) {
    if (this.lethalPending.has(actor)) return;
    const route = this.routes.get(actor);
    if (!route) return;
    const now = this.clock();
    let changed = false;
    while (route.index + 1 < route.nodes.length) {
      const next = route.nodes[route.index + 1]!,
        duration = next.direction % 2 === 0 ? 520 : 400;
      if (now - route.stepAt < duration) break;
      route.stepAt += duration;
      route.index++;
      actor.hero.MapPosX = next.x;
      actor.hero.MapPosY = next.y;
      actor.hero.MapDir = next.direction;
      actor.revision++;
      changed = true;
    }
    if (changed) this.refresh();
  }
  async close() {
    this.cold.close();
    this.harden.close();
    this.poison.close();
    this.monsterRewards?.close();
    await this.ground.close();
    await this.monsterMotion.close();
  }
  tick() {
    this.ground.tick();
    const lifecycleAt = this.clock();
    const poisoned = this.poison.tick(
      this.monsters,
      lifecycleAt,
      (m, attacker, damage) => this.combat.poisonDamage(m, attacker, damage),
      (m, packet) => this.monsterEvent(m, packet),
    );
    this.cold.tick(this.monsters, lifecycleAt, (m, packet) => this.monsterEvent(m, packet), poisoned);
    this.harden.tick(this.monsters, lifecycleAt, (m, packet) => this.monsterEvent(m, packet));
    this.combat.tickShields();
    this.parties.tick();
    this.trades.tick();
    if (lifecycleAt - this.partyLifeAt >= 1000 || lifecycleAt < this.partyLifeAt) {
      this.partyLifeAt = lifecycleAt;
      this.parties.lifeTick();
    }
    this.manaRegeneration?.tick(this.actors, lifecycleAt);
    this.restRecovery.tick(this.actors, lifecycleAt);
    this.wingWear.tick(this.actors, lifecycleAt);
    this.wingRegeneration.tick(this.actors, lifecycleAt);
    this.potionRecovery.tick(this.actors, lifecycleAt);
    for (const actor of this.actors.values()) {
      const at = this.playerDeaths.get(actor);
      if (
        at === undefined ||
        actor.hero.Life !== 0 ||
        !playerRespawnDue(this.clock(), at) ||
        !actor.respawn ||
        this.respawning.has(actor)
      )
        continue;
      this.respawning.add(actor);
      try {
        const task = actor.respawn();
        if (task) void task.catch(() => actor.disconnect()).finally(() => this.respawning.delete(actor));
        else this.respawning.delete(actor);
      } catch {
        this.respawning.delete(actor);
        actor.disconnect();
      }
    }
    for (const actor of this.actors.values()) this.sync(actor);
    this.monsterMotion.dispatchDeaths(this.monsters);
    this.monsterRespawn.tick();
    this.monsterMotion.tick(this.monsters);
    if (this.monsters.size || [...this.monsterViews.values()].some((view) => view.size)) this.refresh();
  }
  /** ProtocolMove.cpp MoveCheckClientPos: bounded reachability and carried time debt.
   * Charge observed progress, not the entire newly requested future path. */
  private claim(actor: Actor, x: number, y: number): number | null {
    if (!this.valid(actor.hero.MapNumber, x, y)) return null;
    const route = this.routes.get(actor);
    if (!route) return null;
    const now = this.clock(),
      queue = [{ x, y, d: 0 }],
      seen = new Set([x + "," + y]);
    let best = Infinity;
    for (let i = 0; i < queue.length; i++) {
      const cell = queue[i]!;
      route.nodes.forEach((node, index) => {
        if (node.x === cell.x && node.y === cell.y) best = Math.min(best, index + cell.d);
      });
      if (cell.d === 3) continue;
      for (const [dx, dy] of directions) {
        const nx = cell.x + dx,
          ny = cell.y + dy,
          key = nx + "," + ny;
        if (!seen.has(key) && this.valid(actor.hero.MapNumber, nx, ny)) {
          seen.add(key);
          queue.push({ x: nx, y: ny, d: cell.d + 1 });
        }
      }
    }
    let need = route.virtualAt + best * 200;
    if (x === actor.hero.MapPosX && y === actor.hero.MapPosY) need = Math.min(need, now + 400);
    if (!Number.isFinite(need) || need > now + 400) return null;
    return Math.max(now - 600, need);
  }
  equipmentChanged(actor: Actor, packet: Buffer) {
    for (const other of this.actors.values()) if (this.visible(other, actor)) other.send(packet);
  }
  position(actor: Actor) {
    this.sync(actor);
    actor.send(Buffer.from([0xc1, 7, 0x11, actor.id >>> 8, actor.id & 255, actor.hero.MapPosX, actor.hero.MapPosY]));
  }
  setPosition(actor: Actor, packet: Buffer) {
    if (actor.hero.Life <= 0 || actor.travel) return;
    this.sync(actor);
    const x = packet[3]!,
      y = packet[4]!,
      virtualAt = this.claim(actor, x, y);
    if (virtualAt === null) {
      this.position(actor);
      return;
    }
    actor.hero.MapPosX = x;
    actor.hero.MapPosY = y;
    actor.revision++;
    this.routes.set(actor, {
      nodes: [{ x, y, direction: actor.hero.MapDir }],
      virtualAt,
      stepAt: this.clock(),
      index: 0,
    });
    this.refresh();
    this.broadcast(actor, Buffer.from([0xc1, 7, 0x11, actor.id >>> 8, actor.id & 255, x, y]));
  }
  move(actor: Actor, packet: Buffer) {
    if (actor.hero.Life <= 0 || actor.travel) return;
    if (packet.length < 6) throw Error("Invalid movement packet");
    const count = packet[5]! & 15,
      dir = packet[5]! >> 4;
    if (count > 13 || dir > 7 || packet.length !== 6 + Math.ceil(count / 2)) throw Error("Invalid movement path");
    this.sync(actor);
    let x = packet[3]!,
      y = packet[4]!;
    const virtualAt = this.claim(actor, x, y);
    if (virtualAt === null) {
      this.position(actor);
      return;
    }
    const nodes: Cell[] = [{ x, y, direction: dir }];
    for (let i = 0; i < count; i++) {
      const value = packet[6 + (i >> 1)]!,
        step = i & 1 ? value & 15 : value >> 4;
      if (step > 7) throw Error("Invalid movement direction");
      const [dx, dy] = directions[step]!;
      x += dx;
      y += dy;
      if (!this.valid(actor.hero.MapNumber, x, y)) {
        this.position(actor);
        return;
      }
      nodes.push({ x, y, direction: step });
    }
    actor.rest = undefined;
    actor.viewState = 0;
    actor.hero.MapPosX = nodes[0]!.x;
    actor.hero.MapPosY = nodes[0]!.y;
    actor.hero.MapDir = dir;
    actor.revision++;
    this.routes.set(actor, { nodes, virtualAt, stepAt: this.clock(), index: 0 });
    this.refresh();
    this.broadcast(actor, Buffer.from([0xc1, 8, 0x10, actor.id >>> 8, actor.id & 255, x, y, dir << 4]));
  }
  enableGates(gates: ReadonlyMap<number, Readonly<Gate>>, random?: () => number) {
    this.gates = gates;
    if (random) this.gateRandom = random;
  }
  /** CGTeleportRecv nonzero branch: CheckGateLevel, then gObjMoveGate. Unconfirmed
   * source quirks are documented in COMBAT.md. Returns whether the actor moved. */
  moveGate(actor: Actor, number: number, busy = false) {
    if (this.actors.get(actor.id) !== actor) throw Error("Stale gate actor");
    this.sync(actor);
    const h = actor.hero,
      entry = this.gates.get(number),
      reply = (map: number, x: number, y: number, direction: number) =>
        actor.send(Buffer.from([0xc1, 8, 0x1c, number, map, x, y, direction])),
      clear = () => {
        actor.visible.clear();
        this.monsterViews.delete(actor);
        this.merchantViews.delete(actor);
        this.ground.forget(actor);
      },
      // gObjMoveGateFail: stay in place, rebuild the viewport after the client acknowledges.
      fail = () => {
        clear();
        actor.travel = true;
        reply(h.MapNumber, h.MapPosX, h.MapPosY, h.MapDir);
        this.refresh();
        return false;
      };
    if (
      !entry ||
      h.MapNumber !== entry.map ||
      h.cLevel < gateRequiredLevel(entry, h.Class >> 4 === 3) ||
      !this.inGate(actor, entry)
    ) {
      const needed = entry ? gateRequiredLevel(entry, h.Class >> 4 === 3) : 0;
      if (entry && needed !== 0 && h.cLevel < needed && h.MapNumber === entry.map && this.inGate(actor, entry))
        actor.send(commandNotice((this.messages ??= readMessagesSync()).text(319, needed)));
      clear();
      reply(h.MapNumber, h.MapPosX, h.MapPosY, h.MapDir);
      this.refresh();
      return false;
    }
    // Devil Square invitations are not implemented, so gates 58..61 stay silently unavailable.
    if (number >= 58 && number <= 61) return false;
    if (actor.travel) return fail();
    const destination = gateDestination(this.gates, number, this.gateRandom, this.terrain.get(0));
    if (!destination) return fail();
    const slot = (at: number) => {
        const bytes = Buffer.from(h.Inventory.slice(at * 20, at * 20 + 20), "hex");
        return bytes[0]! | ((bytes[7]! & 128) << 1);
      },
      helper = slot(8),
      wing = slot(7),
      rings = [slot(9), slot(10)];
    if (destination.map === 7 && (helper === 13 * 32 + 2 || helper === 13 * 32 + 3)) return fail();
    if (
      destination.map === 10 &&
      ((helper !== 13 * 32 + 3 && (wing < 12 * 32 || wing > 12 * 32 + 6)) ||
        helper === 13 * 32 + 2 ||
        rings.includes(13 * 32 + 10))
    )
      return fail();
    const required = gateRequiredLevel(this.gates.get(destination.gate)!, h.Class >> 4 === 3);
    // DarksTeam Messages.ini MSG319: the destination's level requirement is told to the player (the base source
    // refuses silently).
    if (required !== 0 && h.cLevel < required)
      actor.send(commandNotice((this.messages ??= readMessagesSync()).text(319, required)));
    if (
      busy ||
      h.Life <= 0 ||
      (required !== 0 && h.cLevel < required) ||
      !this.valid(destination.map, destination.x, destination.y)
    )
      return fail();
    this.warp(actor, destination.map, destination.x, destination.y, destination.direction, number);
    return true;
  }
  /** gObjTeleport / the successful end of gObjMoveGate: the actor leaves its viewport, any open trade is
   * closed (SOURCE_BUG_FIXES #15), the position changes at once and the client gets 1C with `gate` until it
   * acknowledges with F3/12. The caller has validated the destination. */
  warp(actor: Actor, map: number, x: number, y: number, direction = 0, gate = 1) {
    if (this.actors.get(actor.id) !== actor || !this.valid(map, x, y)) throw Error("Invalid warp");
    const h = actor.hero;
    actor.rest = undefined;
    actor.viewState = 0;
    this.trades.forget(actor);
    h.MapNumber = map;
    h.MapPosX = x;
    h.MapPosY = y;
    h.MapDir = direction & 7;
    actor.revision++;
    this.routes.set(actor, {
      nodes: [{ x, y, direction: h.MapDir }],
      virtualAt: this.clock(),
      stepAt: this.clock(),
      index: 0,
    });
    actor.visible.clear();
    this.monsterViews.delete(actor);
    this.merchantViews.delete(actor);
    this.ground.forget(actor);
    actor.travel = true;
    actor.send(Buffer.from([0xc1, 8, 0x1c, gate, map, x, y, direction]));
    this.refresh();
  }
  /** CGTeleportRecv MoveNumber 0 + gObjCheckTeleportArea + gObjTeleportMagicUse. The
   * area check precedes learning and cost; refusal returns the old coordinates as
   * encrypted 1C, while unlearned/unaffordable casts are silent. The 0x19 animation
   * is broadcast at the old position before the owner-only move. */
  async teleportSkill(actor: Actor, x: number, y: number) {
    const skill = this.skillDefinitions.get(6);
    if (this.actors.get(actor.id) !== actor || actor.travel || !skill || !actor.spellCost) return;
    this.sync(actor);
    const refuse = () =>
        actor.send(
          Buffer.from([
            0xc1,
            8,
            0x1c,
            0,
            actor.hero.MapNumber,
            actor.hero.MapPosX,
            actor.hero.MapPosY,
            actor.hero.MapDir,
          ]),
        ),
      allowed = () => {
        const h = actor.hero,
          terrain = this.terrain.get(h.MapNumber);
        return (
          Boolean(terrain) &&
          h.MapNumber <= 16 &&
          x >= h.MapPosX - 8 &&
          x <= h.MapPosX + 8 &&
          y >= h.MapPosY - 8 &&
          y <= h.MapPosY + 8 &&
          terrain![y * 256 + x] === 0 &&
          (terrain![h.MapPosY * 256 + h.MapPosX]! & 1) === 0
        );
      };
    if (!allowed()) return refuse();
    const vitals = spellVitals({ ...actor.hero, MagicList: this.magicList(actor) }, actor.ability ?? 0, skill);
    if (!vitals.ok) {
      if (vitals.reason === "not_enough_mana" || vitals.reason === "not_enough_ability")
        actor.send(manaRegenerationPacket(actor.hero.Mana, actor.ability ?? 0));
      return;
    }
    try {
      if (!(await actor.spellCost({ skill: 6, wear: null }))) return;
      // The committed cost stays spent if the actor moved, died or left during the DB wait.
      if (this.actors.get(actor.id) !== actor || actor.travel || actor.hero.Life <= 0 || !allowed()) return;
      this.broadcast(
        actor,
        Buffer.from([0xc1, 8, 0x19, 6, actor.id >>> 8, actor.id & 255, actor.id >>> 8, actor.id & 255]),
      );
      actor.rest = undefined;
      actor.viewState = 0;
      actor.hero.MapPosX = x;
      actor.hero.MapPosY = y;
      actor.revision++;
      this.routes.set(actor, {
        nodes: [{ x, y, direction: actor.hero.MapDir }],
        virtualAt: this.clock(),
        stepAt: this.clock(),
        index: 0,
      });
      // gObjViewportListProtocolDestroy: rebuild the caster's own viewport at the new cell.
      actor.visible.clear();
      this.monsterViews.delete(actor);
      this.merchantViews.delete(actor);
      this.ground.forget(actor);
      this.refresh();
    } finally {
      if (this.actors.get(actor.id) === actor) actor.send(manaRegenerationPacket(actor.hero.Mana, actor.ability ?? 0));
    }
  }
  /** F3/12 after a gate reply: the client has loaded the map, so rebuild the viewport. */
  travelReady(actor: Actor) {
    if (this.actors.get(actor.id) !== actor || !actor.travel) return;
    actor.travel = false;
    this.refresh();
  }
  /** gObjMoveIsInRect: current cell, or cells of the current path reached within two 200ms steps. */
  private inGate(actor: Actor, gate: Readonly<Gate>) {
    const inside = (x: number, y: number) =>
        x >= gate.startX - 5 && x <= gate.endX + 5 && y >= gate.startY - 5 && y <= gate.endY + 5,
      h = actor.hero;
    if (inside(h.MapPosX, h.MapPosY)) return true;
    const route = this.routes.get(actor);
    if (!route) return false;
    const now = this.clock();
    let at = route.stepAt;
    for (let i = route.index + 1; i < route.nodes.length; i++) {
      at += route.nodes[i]!.direction % 2 === 0 ? 520 : 400;
      if (at - now > 400) break;
      if (inside(route.nodes[i]!.x, route.nodes[i]!.y)) return true;
    }
    return false;
  }
  turn(actor: Actor, packet: Buffer) {
    if (packet.length !== 5 || packet[3]! > 7 || ![102, 108, 109, 110].includes(packet[4]!))
      throw Error("Unsupported actor action");
    if (this.actors.get(actor.id) !== actor || actor.hero.Life <= 0) return;
    const action = packet[4]!;
    actor.hero.MapDir = packet[3]!;
    actor.revision++;
    const result = Buffer.from([0xc1, 7, 0x18, actor.id >>> 8, actor.id & 255, packet[3]!, action]);
    if (action === 102)
      this.broadcast(actor, result); // Preserve established turn acknowledgement.
    else {
      actor.rest = action as 108 | 109 | 110;
      actor.viewState = action - 106;
      this.equipmentChanged(actor, result); // Source CGActionRecv: peer VpPlayer2 only.
    }
  }
}
