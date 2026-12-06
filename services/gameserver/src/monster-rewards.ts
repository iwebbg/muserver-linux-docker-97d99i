import { rollItemDrops } from "./config/item-drops.ts";
import { randomUUID } from "node:crypto";
import type { World, Actor } from "./world.ts";
import type { Monster, MonsterDefinition } from "./monsters.ts";
import type { MonsterDropSettings } from "./config/monster-drops.ts";
import { buildCommonDropList, buildExcellentDropList, type DropTemplate } from "./monster-drop-lists.ts";
import { resolveMonsterDrop } from "./monster-drop.ts";
import { rollZenDrops } from "./config/zen-drops.ts";
import { legacyCombatRandom } from "./normal-combat.ts";
import { log } from "./logger.ts";
/** Population-owned ordinary monsters; special event/quest lifecycles are separate.
 * Class43 has its literal source Box of Luck branch, not the common RNG. */
export function ordinaryMonsterDrop(monster: Monster) {
  return (
    Number.isInteger(monster.id) &&
    monster.id >= 0 &&
    monster.id <= 4799 &&
    monster.spawn.section < 3 &&
    monster.map !== 9 &&
    monster.map < 11 &&
    monster.definition < 200 &&
    ![44, 53, 54, 55, 56, 76, 78, 79, 80, 81, 82, 83, 131, 132, 133, 134].includes(monster.definition) &&
    monster.attributes.attribute !== 100
  );
}
interface Death {
  readonly killer: Actor;
  readonly top: Actor | null;
  readonly money: number;
  readonly generation: number;
  readonly request: string;
  readonly ready: Promise<void>;
}
/** World-owned drop RNG/pools. No await of a contributing session from the
 * ground FIFO; the source Money calculation is frozen before EXP SQL awaits. */
export class MonsterRewards {
  private readonly common = new Map<number, readonly DropTemplate[]>();
  private readonly excellent = new WeakMap<Monster, readonly DropTemplate[]>();
  private readonly deaths = new WeakMap<Monster, Death>();
  private readonly pending = new WeakSet<Monster>();
  private closed = false;
  private readonly generations = new Map<number, number>();
  private readonly world: World;
  private readonly random: () => number;
  constructor(
    world: World,
    definitions: ReadonlyMap<number, MonsterDefinition>,
    settings: MonsterDropSettings,
    random = legacyCombatRandom,
  ) {
    this.world = world;
    this.random = random;
    if (!settings.enabled || ![...world.monsters.values()].some(ordinaryMonsterDrop)) return;
    for (let id = 0; id < 200; id++) {
      const monster = definitions.get(id);
      if (!monster || monster.level > 149) continue;
      this.common.set(
        monster.level,
        buildCommonDropList(
          world.dropDefinitions(),
          monster.level,
          monster.maxItemLevel,
          settings,
          random,
          this.common.get(monster.level),
        ),
      );
    }
    for (const monster of world.monsters.values())
      if (ordinaryMonsterDrop(monster))
        this.excellent.set(
          monster,
          buildExcellentDropList(
            world.dropDefinitions(),
            monster.attributes.level,
            monster.attributes.maxItemLevel,
            random,
          ),
        );
  }
  held(monster: Monster) {
    return this.deaths.has(monster) || this.pending.has(monster);
  }
  close() {
    this.closed = true;
  }
  respawn(previous: Monster, next: Monster) {
    const pool = this.excellent.get(previous);
    if (pool) this.excellent.set(next, pool); // gObjMonsterRegen keeps warehouse candidates.
  }
  killed(
    monster: Monster,
    killer: Actor,
    contributors: readonly { actor: Actor; damage: number }[],
    money: number,
    ready: Promise<void>,
  ) {
    if (this.closed || !this.excellent.has(monster) || !ordinaryMonsterDrop(monster) || this.deaths.has(monster))
      return;
    const generation = (this.generations.get(monster.id) ?? 0) + 1;
    if (generation > 2147483647 || !this.world.scheduleMonsterDeath(monster, killer)) return;
    let top: Actor | null = null,
      damage = 0;
    for (const row of contributors)
      if (row.damage > damage) {
        top = row.actor;
        damage = row.damage;
      }
    this.generations.set(monster.id, generation);
    this.deaths.set(monster, { killer, top, money, generation, request: randomUUID(), ready });
  }
  dispatch(monster: Monster, killer: Actor) {
    try {
      this.dispatchNow(monster, killer);
    } catch {
      log("error", "monster_reward_failed", { monster: monster.id });
    }
  }
  private dispatchNow(monster: Monster, killer: Actor) {
    const death = this.deaths.get(monster),
      w = this.world;
    if (this.closed || !death || death.killer !== killer || w.monsters.get(monster.id) !== monster || monster.life > 0)
      return;
    this.deaths.delete(monster);
    const top = death.top && w.actors.get(death.top.id) === death.top ? death.top : null,
      looter = top ? { account: top.account, name: top.hero.Name } : null,
      result =
        monster.definition === 43
          ? {
              item: { definition: 459, level: 0, durability: 255, skill: 0, luck: 0, option: 0, excellent: 0 },
              zen: [],
            }
          : resolveMonsterDrop(
              {
                level: monster.attributes.level,
                map: monster.map,
                x: monster.x,
                y: monster.y,
                money: death.money,
                itemRate: monster.attributes.itemRate,
                moneyRate: monster.attributes.moneyRate,
                dropPercent: Math.min(100, w.gameplay.itemDropPercent + w.events.dropBonus),
                moneyBonus: 0,
                common: this.common.get(monster.attributes.level) ?? [],
                excellent: this.excellent.get(monster) ?? [],
                excellentOptions: w.excellentOptions,
              },
              w.dropDefinitions(),
              this.random,
            ),
      extraZen = rollZenDrops(
        w.zenDrops,
        { definition: monster.definition, level: monster.attributes.level, map: monster.map },
        this.random,
      ).map((money) => ({ x: monster.x, y: monster.y, money })),
      extraItems =
        monster.definition === 43
          ? []
          : rollItemDrops(
              w.itemDrops,
              { definition: monster.definition, level: monster.attributes.level, map: monster.map },
              w.dropDefinitions(),
              this.random,
              w.excellentOptions,
            ),
      drops = [
        ...extraItems.map((item) => ({
          map: monster.map,
          x: monster.x,
          y: monster.y,
          item: { ...item, durability: item.durability & 255 },
          looter,
        })),
        ...(result.item
          ? [
              {
                map: monster.map,
                x: monster.x,
                y: monster.y,
                item: { ...result.item, durability: result.item.durability & 255 },
                looter,
              },
            ]
          : []),
        ...[...result.zen, ...(monster.definition === 43 ? [] : extraZen)]
          .filter((row) => row.x >= 0 && row.x <= 255 && row.y >= 0 && row.y <= 255)
          .map((row) => ({ map: monster.map, ...row })),
      ];
    this.pending.add(monster);
    void death.ready
      .then(async () => {
        if (this.closed || w.monsters.get(monster.id) !== monster) return;
        await w.ground.awardItems({ source: monster.id, generation: death.generation, request: death.request, drops });
      })
      .catch(() => {
        log("error", "monster_reward_failed", { monster: monster.id, generation: death.generation });
      })
      .finally(() => this.pending.delete(monster));
  }
}
