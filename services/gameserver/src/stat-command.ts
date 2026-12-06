import type { Messages } from "./config/messages.ts";
import { validateHero, type Hero } from "./character-packets.ts";
/** Reason check only: validateStatReply does not format text. */
const noMessages: Messages = { text: () => "" };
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
/** DTData/Messages.ini MSG11..25; the VIP and unsupported-health refusals have no DarksTeam text. */
export function statCommandMessage(
  reason: string,
  messages: Messages,
  stat = 0,
  limit: number | null = null,
  current = 0,
) {
  const needed = () => {
    if (!Number.isSafeInteger(limit) || limit! < 0) throw Error("Invalid stat command limit");
    return limit!;
  };
  switch (reason) {
    case "added":
      return messages.text(25);
    case "disabled":
      return messages.text(11);
    case "level":
      return messages.text(12, needed());
    case "money":
      return messages.text(13, needed());
    case "gm":
      return messages.text(14);
    case "vip":
      return "Only VIP players can use the add command.";
    case "points":
      return messages.text(15);
    case "amount":
      return messages.text(16);
    case "stat_limit":
      if (!Number.isInteger(stat) || stat < 0 || stat > 3) throw Error("Invalid stat command stat");
      return current >= needed() ? messages.text(17 + stat) : messages.text(21 + stat, needed());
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
  statCommandMessage(result?.reason, noMessages, input.stat, result?.limit ?? 0);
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
