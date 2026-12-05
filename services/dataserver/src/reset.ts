import { statFields, type StatHero } from "./add-stats.ts";
import { characterTemplate } from "./character-template.ts";
import type { ResetRule } from "./config/reset-rules.ts";
import type { ResetCommandSettings } from "./config/reset-command.ts";
export const resetStateFields = [
  "cLevel",
  "Experience",
  "Resets",
  "GrandResets",
  ...statFields,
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
  const integer = (value: number, max: number) => Number.isInteger(value) && value >= 0 && value <= max;
  if (
    !integer(hero.cLevel, 400) ||
    hero.cLevel < 1 ||
    ![0, 1, 16, 17, 32, 33, 48].includes(hero.Class) ||
    statFields.some((key) => !integer(hero[key], 32767)) ||
    !integer(hero.LevelUpPoint, 2147483647) ||
    !integer(hero.Experience, 2147483647) ||
    !integer(hero.Resets, 2147483647) ||
    !integer(hero.GrandResets, 2147483647) ||
    !integer(hero.Money, 2000000000) ||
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
  const refuse = (reason: string) => ({ ok: false, reason, ...state, credits });
  if (!policy.enabled) return refuse("disabled");
  if (hero.Life <= 0) return refuse("dead");
  const matches = rules.filter(
    (r) =>
      (r.classCode === -1 || r.classCode === hero.Class) &&
      (r.minResets === -1 || hero.Resets >= r.minResets) &&
      (r.maxResets === -1 || hero.Resets <= r.maxResets),
  );
  if (!matches.length) return refuse("no_rule");
  if (matches.length !== 1) return refuse("ambiguous_rule");
  const rule = matches[0]!,
    nextResets = hero.Resets + 1,
    tier = hero.IsVip === 1 && hero.VipExpirationTime > now ? rule.vip : rule.normal;
  // Conservative boundary: never advance beyond a configured finite maximum.
  if (nextResets > 2147483647 || (rule.maxResets !== -1 && nextResets > rule.maxResets)) return refuse("reset_limit");
  if (hero.cLevel < tier.minLevel) return refuse("level");
  if (tier.clearInventory || tier.requireItem || rule.clearPlayerKills || [5, 6].includes(tier.bonusPointsFormula))
    return refuse("unsupported_policy");
  const occupied = (first: number, end: number) => {
    for (let slot = first; slot < end; slot++)
      if ((inventory[slot * 10]! | ((inventory[slot * 10 + 7]! & 128) << 1)) !== 511) return true;
    return false;
  };
  if (tier.requireEmptyInventory === 1 && occupied(0, 12)) return refuse("equipment");
  if (tier.requireEmptyInventory === 2 && occupied(0, 76)) return refuse("inventory");
  const price = tier.price * (tier.priceFormula === 1 ? nextResets : 1);
  if (!Number.isSafeInteger(price) || price > 2000000000) return refuse("numeric_limit");
  if (hero.Money < price) return refuse("money");
  const sum = statFields.reduce((total, key) => total + hero[key], 0),
    bonus = tier.bonusPoints,
    points = [
      hero.LevelUpPoint + bonus,
      hero.LevelUpPoint + bonus * nextResets,
      bonus * nextResets,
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
  return {
    ok: true,
    reason: "reset",
    ...state,
    ...stats,
    cLevel: 1,
    Experience: 0,
    Resets: nextResets,
    LevelUpPoint: points,
    Money: hero.Money - price,
    MaxLife,
    MaxMana,
    Life: Math.min(hero.Life, MaxLife),
    Mana: Math.min(hero.Mana, MaxMana),
    credits: credits + tier.bonusCredits,
  };
}
