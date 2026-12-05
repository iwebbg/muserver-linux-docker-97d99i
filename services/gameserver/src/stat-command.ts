import { validateHero, type Hero } from "./character-packets.ts";
export const statNames = ["Strength", "Dexterity", "Vitality", "Energy"] as const;
export const statReplyFields = [...statNames, "LevelUpPoint", "Money", "Life", "Mana", "MaxLife", "MaxMana"] as const;
const commands = ["/addstr", "/addagi", "/addvit", "/addene"];
export function statCommand(
  text: string,
  syntaxes: readonly string[] = commands,
): { kind: "add"; stat: number; amount: number } | { kind: "usage"; command: string } | { kind: "unsupported" } {
  const stat = syntaxes.findIndex((name) => text === name || text.startsWith(name + " "));
  if (stat < 0) return { kind: "unsupported" };
  const name = syntaxes[stat]!,
    amount = /^ ([1-9]\d{0,8})$/.exec(text.slice(name.length));
  return amount ? { kind: "add", stat, amount: Number(amount[1]) } : { kind: "usage", command: name };
}
export function statCommandMessage(reason: string) {
  switch (reason) {
    case "added":
      return "Points added successfully, relog to refresh your stats."; // DTData Messages.ini MSG25
    case "disabled":
      return "Add command is currently disabled.";
    case "level":
      return "Your level is too low for the add command.";
    case "money":
      return "Not enough Zen for the add command.";
    case "gm":
      return "Only Game Masters can use the add command.";
    case "vip":
      return "Only VIP players can use the add command.";
    case "points":
      return "You do not have enough points.";
    case "amount":
      return "You cannot add so much points at once.";
    case "stat_limit":
      return "The requested stat would exceed its limit.";
    case "unsupported_health":
      return "Current health state is not supported for stat allocation.";
    default:
      throw Error("Invalid stat command reason");
  }
}
/** A bulk command receives source notice0D, not an invented bulk F3/06 grant.
 * Validate exact owned-point conservation before updating the world actor. */
export function validateStatReply(
  hero: Hero,
  input: { stat: number; amount: number },
  result: any,
  revision: number,
): Hero {
  statCommandMessage(result?.reason);
  if (
    typeof result?.ok !== "boolean" ||
    result.ok !== (result.reason === "added") ||
    result.Inventory !== hero.Inventory ||
    result.revision !== revision + (result.ok ? 1 : 0) ||
    statNames.some((key) => !Number.isInteger(result[key]) || result[key] < 0 || result[key] > 32767) ||
    !Number.isInteger(result.LevelUpPoint) ||
    result.LevelUpPoint < 0 ||
    result.LevelUpPoint > 2147483647 ||
    !Number.isInteger(result.Money) ||
    result.Money < 0 ||
    result.Money > hero.Money ||
    [result.Life, result.Mana, result.MaxLife, result.MaxMana].some(
      (n) => !Number.isFinite(n) || n < 0 || n > 2147483647,
    )
  )
    throw Error("Invalid stat command reply");
  if (result.ok) {
    if (
      statNames.some((key, i) => result[key] !== hero[key] + (i === input.stat ? input.amount : 0)) ||
      result.LevelUpPoint !== hero.LevelUpPoint - input.amount ||
      result.Life !== hero.Life ||
      result.Mana !== hero.Mana ||
      result.MaxLife < result.Life ||
      result.MaxMana < result.Mana
    )
      throw Error("Invalid stat conservation");
  } else if (statReplyFields.some((key) => result[key] !== hero[key])) throw Error("Invalid refused stat mutation");
  return validateHero({ ...hero, ...Object.fromEntries(statReplyFields.map((key) => [key, result[key]])) });
}
