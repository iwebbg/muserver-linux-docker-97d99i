import type { ItemDefinition } from "./items/definitions.ts";
import { dropRoll, type DropTemplate } from "./monster-drop-lists.ts";
import { legacyCombatRandom } from "./normal-combat.ts";
/** Requested pre-Convert options from gObjMonsterDieGiveItem, not item10. */
export interface RolledItem extends DropTemplate {
  readonly skill: number;
  readonly luck: number;
  readonly option: number;
  readonly excellent: number;
  readonly serial: boolean;
}
export interface MonsterDropInput {
  level: number;
  map: number;
  x: number;
  y: number;
  money: number;
  itemRate: number;
  moneyRate: number;
  dropPercent: number;
  moneyBonus: number;
  common: readonly DropTemplate[];
  excellent: readonly DropTemplate[];
  /** Operator range of excellent option bits; absent keeps the source NewOptionRand. */
  excellentOptions?: ExcellentOptionRange;
}
export interface ExcellentOptionRange {
  readonly min: number;
  readonly max: number;
}
/** MU_EXCELLENT_DROP_MIN/MAX_OPTIONS (DarksTeam Common.ini [ExcellentItemDrop]); 0/0 keeps the source algorithm. */
export function readExcellentOptionRange(env: NodeJS.ProcessEnv = {}): ExcellentOptionRange | undefined {
  const read = (name: string) => {
    const v = env[name] ?? "0";
    if (!/^\d$/.test(v) || Number(v) > 6) throw Error(`Invalid ${name}`);
    return Number(v);
  };
  const min = read("MU_EXCELLENT_DROP_MIN_OPTIONS"),
    max = read("MU_EXCELLENT_DROP_MAX_OPTIONS");
  if (!min && !max) return undefined;
  if (min < 1 || max < min) throw Error("Invalid MU_EXCELLENT_DROP_MIN_OPTIONS/MAX_OPTIONS");
  return Object.freeze({ min, max });
}
/** Source NewOptionRand. Its level argument is unused; don't invent a tier. */
export function excellentDropOptions(random = legacyCombatRandom, range?: ExcellentOptionRange) {
  if (range) {
    // Distinct option bits: count uniform in [min,max], then each bit drawn without repetition.
    const count = range.min + dropRoll(random, range.max - range.min + 1),
      free = [0, 1, 2, 3, 4, 5];
    let result = 0;
    for (let i = 0; i < count; i++) result |= 1 << free.splice(dropRoll(random, free.length), 1)[0]!;
    return result;
  }
  let result = 1 << dropRoll(random, 6);
  if (result & 2 && dropRoll(random, 2) !== 0) result = 1 << dropRoll(random, 6);
  if (dropRoll(random, 4) === 0) result |= 1 << dropRoll(random, 6);
  return result;
}
/** gObjMonsterDieGiveItem ordinary branch AFTER event/quest interception.
 * Does not substitute for those handlers or manufacture an absent list. */
export function resolveMonsterDrop(
  input: MonsterDropInput,
  items: ReadonlyMap<number, Readonly<ItemDefinition>>,
  random = legacyCombatRandom,
) {
  const integer = (n: number, min: number, max: number) => Number.isInteger(n) && n >= min && n <= max;
  if (
    !integer(input.level, 0, 32767) ||
    !integer(input.map, 0, 16) ||
    input.map === 9 ||
    !integer(input.x, 0, 255) ||
    !integer(input.y, 0, 255) ||
    !integer(input.money, -2147483648, 2147483647) ||
    !integer(input.itemRate, 0, 2147483647) ||
    !integer(input.moneyRate, 0, 2147483647) ||
    !integer(input.dropPercent, 0, 100) ||
    !integer(input.moneyBonus, 0, 32767) ||
    input.common.length > 1000 ||
    input.excellent.length > 120
  )
    throw Error("Invalid ordinary drop state");
  const zen: { x: number; y: number; money: number }[] = [],
    none = () => Object.freeze({ item: null as RolledItem | null, zen: Object.freeze(zen) }),
    itemRate = Math.max(1, input.itemRate),
    moneyRate = Math.max(1, input.moneyRate);
  let excellentRoll = dropRoll(random, 120),
    candidate: DropTemplate | undefined,
    itemDrop = false;
  if (excellentRoll === 1) {
    const count = input.excellent.length;
    if (count < 1 || count > 119) return none();
    candidate = input.excellent[dropRoll(random, count)]!;
    const metadata = items.get(candidate.definition);
    if (!metadata) throw Error("Missing excellent drop metadata");
    if (metadata.classes.some((n) => n > 1)) excellentRoll = dropRoll(random, 100);
    if (excellentRoll !== 0 && dropRoll(random, itemRate) < input.dropPercent) itemDrop = true;
  } else if (dropRoll(random, itemRate) < input.dropPercent && input.common.length && input.level < 150) {
    candidate = input.common[dropRoll(random, input.common.length)]!;
    itemDrop = true;
  }
  let item: RolledItem | null = null;
  if (itemDrop && candidate) {
    const metadata = items.get(candidate.definition);
    if (!metadata) throw Error("Missing ordinary drop metadata");
    let level = candidate.level,
      skillRate = 6,
      luckRate = 4,
      excellent = 0;
    const optionRoll = dropRoll(random, 100),
      optionCase = dropRoll(random, 3);
    if (excellentRoll === 1) {
      skillRate = 100;
      luckRate = 1;
      excellent = excellentDropOptions(random, input.excellentOptions);
      level = 0;
    }
    let skill = dropRoll(random, 100) < skillRate ? 1 : 0,
      luck = dropRoll(random, 100) < luckRate ? 1 : 0,
      option =
        optionCase === 0 && optionRoll < 4
          ? 3
          : optionCase === 1 && optionRoll < 8
            ? 2
            : optionCase === 2 && optionRoll < 12
              ? 1
              : 0;
    if ([399, 461, 462, 464].includes(candidate.definition)) {
      skill = 0;
      luck = 0;
      option = 0;
      excellent = 0;
    }
    item = Object.freeze({ ...candidate, level, skill, luck, option, excellent, serial: metadata.serial });
  } else if (input.money >= 1 && dropRoll(random, moneyRate) < 10) {
    let money = Math.fround(input.money);
    money = Math.fround(money + Math.fround(Math.fround(money / 100) * input.moneyBonus));
    money = Math.fround(money + 7);
    if (!Number.isFinite(money) || money >= 2147483648) throw Error("Unrepresentable source Zen amount");
    zen.push(Object.freeze({ x: input.x, y: input.y, money: Math.trunc(money) }));
  }
  if (input.money >= 1 && dropRoll(random, 400) === 1)
    for (let i = 0; i < 4; i++) {
      const x = input.x - 2 + dropRoll(random, 3),
        y = input.y - 2 + dropRoll(random, 3);
      zen.push(Object.freeze({ x, y, money: input.money }));
    }
  return Object.freeze({ item, zen: Object.freeze(zen) });
}
