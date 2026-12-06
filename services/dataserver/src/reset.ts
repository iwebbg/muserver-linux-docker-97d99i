import { statFields, type StatHero } from "./add-stats.ts";
import { characterTemplate } from "./character-template.ts";
import type { GrandResetRule, ResetRule } from "./config/reset-rules.ts";
import type { ResetCommandSettings } from "./config/reset-command.ts";
export const resetPkFields = ["PkLevel", "PkCount", "PkTime"] as const;
export const resetStateFields = [
  "cLevel",
  "Experience",
  "Resets",
  "GrandResets",
  ...statFields,
  ...resetPkFields,
  "LevelUpPoint",
  "Money",
  "Life",
  "Mana",
  "MaxLife",
  "MaxMana",
] as const;
export interface ResetHero extends StatHero {
  Experience: number;
  Resets: number;
  GrandResets: number;
  PkLevel: number | null;
  PkCount: number | null;
  PkTime: number | null;
}
/** DarksTeam documented formula IDs plus website PreviewCharacterReset's next-reset
 * multiplier. No binary parity is claimed. Ambiguous source IDs5/6 refuse.
 * Multiple matching rules refuse rather than guessing class/range precedence. */
export function resetCharacter(
  hero: ResetHero,
  inventory: Buffer,
  rules: readonly ResetRule[],
  policy: ResetCommandSettings,
  credits: number,
  now: number,
) {
  return applyReset(hero, inventory, rules, policy, credits, now, false);
}
export function grandResetCharacter(
  hero: ResetHero,
  inventory: Buffer,
  rules: readonly GrandResetRule[],
  policy: ResetCommandSettings,
  credits: number,
  now: number,
) {
  return applyReset(hero, inventory, rules, policy, credits, now, true);
}
function applyReset(
  hero: ResetHero,
  inventory: Buffer,
  rules: readonly (ResetRule | GrandResetRule)[],
  policy: ResetCommandSettings,
  credits: number,
  now: number,
  grand: boolean,
) {
  const integer = (value: number, max: number) => Number.isInteger(value) && value >= 0 && value <= max;
  if (
    !integer(hero.cLevel, 400) ||
    hero.cLevel < 1 ||
    ![0, 1, 16, 17, 32, 33, 48].includes(hero.Class) ||
    statFields.some((key) => !integer(hero[key], 32767)) ||
    !integer(hero.LevelUpPoint, 2147483647) ||
    !integer(hero.Experience, 0xffffffff) ||
    !integer(hero.Resets, 2147483647) ||
    !integer(hero.GrandResets, 2147483647) ||
    !integer(hero.Money, 2000000000) ||
    resetPkFields.some(
      (key) =>
        hero[key] !== null && (!Number.isInteger(hero[key]) || hero[key]! < -2147483648 || hero[key]! > 2147483647),
    ) ||
    !integer(credits, 2147483647) ||
    !integer(hero.IsVip, 1) ||
    !integer(hero.VipExpirationTime, 2147483647) ||
    !Number.isFinite(now) ||
    [hero.Life, hero.Mana, hero.MaxLife, hero.MaxMana].some((n) => !Number.isFinite(n) || n < 0 || n > 2147483647) ||
    hero.Life > hero.MaxLife ||
    hero.Mana > hero.MaxMana ||
    inventory.length !== 760
  )
    throw Error("Invalid reset state");
  const state = Object.fromEntries(resetStateFields.map((key) => [key, hero[key]])) as Pick<
    ResetHero,
    (typeof resetStateFields)[number]
  >;
  const refuse = (reason: string, limit: number | null = null) => ({
    ok: false,
    reason,
    /** The policy value a refusal names (level, zen, resets), for the DarksTeam message text. */
    limit,
    ...state,
    credits,
    Inventory: inventory.toString("hex"),
    inventoryClear: 0,
    itemSlots: [] as number[],
  });
  if (!policy.enabled) return refuse("disabled");
  if (hero.Life <= 0) return refuse("dead");
  const count = grand ? hero.GrandResets : hero.Resets;
  const minimum = (r: ResetRule | GrandResetRule) => ("minGrandResets" in r ? r.minGrandResets : r.minResets);
  const maximum = (r: ResetRule | GrandResetRule) => ("maxGrandResets" in r ? r.maxGrandResets : r.maxResets);
  const matches = rules.filter(
    (r) =>
      (r.classCode === -1 || r.classCode === hero.Class) &&
      (minimum(r) === -1 || count >= minimum(r)) &&
      (maximum(r) === -1 || count <= maximum(r)),
  );
  if (!matches.length) return refuse("no_rule");
  if (matches.length !== 1) return refuse("ambiguous_rule");
  const rule = matches[0]!,
    nextCount = count + 1,
    vip = hero.IsVip === 1 && hero.VipExpirationTime > now,
    tier = vip ? rule.vip : rule.normal,
    requiredResets = grand && "minGrandResets" in rule ? (vip ? rule.vip : rule.normal).requiredResets : 0;
  // Conservative boundary: never advance beyond a configured finite maximum.
  if (nextCount > 2147483647 || (maximum(rule) !== -1 && nextCount > maximum(rule))) return refuse("reset_limit");
  if (grand && hero.Resets < requiredResets) return refuse("resets", requiredResets);
  if (hero.cLevel < tier.minLevel) return refuse("level", tier.minLevel);
  if ([5, 6].includes(tier.bonusPointsFormula)) return refuse("unsupported_policy");
  // requireItem: `count` bag items (slots 12..75) of the rule's group/index/level are consumed, one per slot. Stacking
  // items (potions, arrows/bolts) keep their quantity in the durability byte, so they are not supported here.
  const wanted = rule.requiredItem.group * 32 + rule.requiredItem.index,
    itemSlots: number[] = [];
  if (tier.requireItem) {
    if ((wanted >= 14 * 32 && wanted <= 14 * 32 + 8) || wanted === 135 || wanted === 143)
      return refuse("unsupported_policy");
    for (let slot = 12; slot < 76 && itemSlots.length < rule.requiredItem.count; slot++)
      if (
        (inventory[slot * 10]! | ((inventory[slot * 10 + 7]! & 128) << 1)) === wanted &&
        ((inventory[slot * 10 + 1]! >> 3) & 15) === rule.requiredItem.level
      )
        itemSlots.push(slot);
    if (itemSlots.length < rule.requiredItem.count)
      return { ...refuse("item", rule.requiredItem.count), itemName: rule.requiredItem.name };
  }
  const occupied = (first: number, end: number) => {
    for (let slot = first; slot < end; slot++)
      if ((inventory[slot * 10]! | ((inventory[slot * 10 + 7]! & 128) << 1)) !== 511) return true;
    return false;
  };
  if (tier.requireEmptyInventory === 1 && occupied(0, 12)) return refuse("equipment");
  if (tier.requireEmptyInventory === 2 && occupied(0, 76)) return refuse("inventory");
  const price = tier.price * (tier.priceFormula === 1 ? nextCount : 1);
  if (!Number.isSafeInteger(price) || price > 2000000000) return refuse("numeric_limit");
  if (hero.Money < price) return refuse("money", price);
  const sum = statFields.reduce((total, key) => total + hero[key], 0),
    bonus = tier.bonusPoints,
    points = [
      hero.LevelUpPoint + bonus,
      hero.LevelUpPoint + bonus * nextCount,
      bonus * nextCount,
      bonus,
      sum + hero.LevelUpPoint + bonus,
      NaN,
      NaN,
      sum + bonus,
    ][tier.bonusPointsFormula]!;
  // F3/03 contains a WORD for free points and HP/MP. Refuse instead of truncating.
  if (!integer(points, 65535) || !integer(credits + tier.bonusCredits, 2147483647)) return refuse("numeric_limit");
  const base = characterTemplate(hero.Class & 0xf0)!,
    stats = Object.fromEntries(statFields.map((key) => [key, tier.resetStats ? base[key] : hero[key]])) as Pick<
      ResetHero,
      (typeof statFields)[number]
    >,
    growth = [
      [1, 2],
      [3, 1],
      [2, 1.5],
      [2, 2],
    ][hero.Class >> 4]!,
    MaxLife = base.Life + (stats.Vitality - base.Vitality) * growth[0]!,
    MaxMana = base.Mana + (stats.Energy - base.Energy) * growth[1]!;
  if (MaxLife <= 0 || MaxMana < 0 || MaxLife > 65535 || MaxMana > 65535) return refuse("numeric_limit");
  const nextInventory = Buffer.from(inventory);
  for (const slot of itemSlots) nextInventory.fill(255, slot * 10, slot * 10 + 10);
  if (tier.clearInventory) nextInventory.fill(255, 0, tier.clearInventory === 1 ? 120 : 760);
  return {
    ok: true,
    reason: grand ? "grand_reset" : "reset",
    ...state,
    ...stats,
    // UserPk.cpp PK_LEVEL_DEFAULT and the website PK-clear preview agree on3/0/0.
    ...(rule.clearPlayerKills ? { PkLevel: 3, PkCount: 0, PkTime: 0 } : {}),
    cLevel: 1,
    Experience: 0,
    // Owner-confirmed contract, matching website resetsAfterGrandReset with
    // grandResetConsumeRequiredResets=true: consume the requirement, preserve excess.
    Resets: grand ? hero.Resets - requiredResets : nextCount,
    GrandResets: grand ? nextCount : hero.GrandResets,
    LevelUpPoint: points,
    Money: hero.Money - price,
    MaxLife,
    MaxMana,
    Life: Math.min(hero.Life, MaxLife),
    Mana: Math.min(hero.Mana, MaxMana),
    credits: credits + tier.bonusCredits,
    Inventory: nextInventory.toString("hex"),
    inventoryClear: tier.clearInventory,
    itemSlots,
    ...(tier.requireItem ? { itemName: rule.requiredItem.name } : {}),
  };
}
