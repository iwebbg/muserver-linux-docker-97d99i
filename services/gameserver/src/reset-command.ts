import type { Hero } from "./character-packets.ts";
import { reasonOnly, type Messages } from "./config/messages.ts";
export function resetCommand(text: string, syntax = "/reset"): "reset" | "usage" | "unsupported" {
  return text === syntax ? "reset" : text.startsWith(syntax + " ") ? "usage" : "unsupported";
}
/** DTData/Messages.ini MSG32..39 and 308 (reset), MSG206..214 (grand reset). The successful grand reset,
 * the dead/rule/policy/limit refusals' own wording is replaced by the generic "cannot ... right now" text. */
export function resetCommandMessage(reason: string, messages: Messages, grand = false, limit: number | null = null) {
  const needed = () => {
    if (!Number.isSafeInteger(limit) || limit! < 0) throw Error("Invalid reset command limit");
    return limit!;
  };
  switch (reason) {
    case "reset":
      if (grand) throw Error("Invalid reset mode");
      return messages.text(308);
    case "grand_reset":
      if (!grand) throw Error("Invalid reset mode");
      return "You have successfully completed a grand reset."; // no DarksTeam text
    case "resets":
      if (!grand) throw Error("Invalid reset mode");
      return messages.text(209, needed());
    case "disabled":
      return messages.text(grand ? 206 : 32);
    case "level":
      return messages.text(grand ? 207 : 33, needed());
    case "money":
      return messages.text(grand ? 211 : 36, needed());
    case "item":
      return messages.text(309);
    case "reset_limit":
      return messages.text(grand ? 210 : 35);
    case "equipment":
      return messages.text(grand ? 213 : 38);
    case "inventory":
      return messages.text(grand ? 214 : 39);
    case "dead":
    case "no_rule":
    case "ambiguous_rule":
    case "unsupported_policy":
    case "numeric_limit":
      return messages.text(grand ? 208 : 34);
    default:
      throw Error("Invalid reset command reason");
  }
}
const stateFields = [
  "cLevel",
  "Experience",
  "Strength",
  "Dexterity",
  "Vitality",
  "Energy",
  "LevelUpPoint",
  "Money",
  "Life",
  "Mana",
  "MaxLife",
  "MaxMana",
  "PkLevel",
] as const;
/** Successful reset closes the world actor; it must not fabricate a live stat refresh.
 * Validate the DataServer snapshot before acknowledging or clearing selection. */
export function validateResetReply(hero: Hero, result: any, revision: number, grand = false): void {
  resetCommandMessage(result?.reason, reasonOnly, grand, result?.limit ?? 0);
  const integer = (n: unknown, max: number): n is number =>
    typeof n === "number" && Number.isInteger(n) && n >= 0 && n <= max;
  if (![0, 1, 2].includes(result?.inventoryClear) || (!result?.ok && result.inventoryClear !== 0))
    throw Error("Invalid reset inventory policy");
  // Consumed required items (older cached replies carry none): bag slots only, never on a refusal.
  const itemSlots: unknown = result.itemSlots ?? [];
  if (
    !Array.isArray(itemSlots) ||
    (!result.ok && itemSlots.length) ||
    itemSlots.some((slot, i) => !Number.isInteger(slot) || slot < 12 || slot > 75 || itemSlots.indexOf(slot) !== i)
  )
    throw Error("Invalid reset item slots");
  if (result.reason === "item" && (typeof result.itemName !== "string" || !/^[\x20-\x7e]{1,64}$/.test(result.itemName)))
    throw Error("Invalid reset item name");
  const expectedInventory = Buffer.from(hero.Inventory, "hex");
  for (const slot of itemSlots as number[]) expectedInventory.fill(255, slot * 10, slot * 10 + 10);
  if (result.inventoryClear) expectedInventory.fill(255, 0, result.inventoryClear === 1 ? 120 : 760);
  if (
    typeof result?.ok !== "boolean" ||
    result.ok !== (result.reason === (grand ? "grand_reset" : "reset")) ||
    result.Inventory !== expectedInventory.toString("hex") ||
    result.revision !== revision + (result.ok ? 1 : 0) ||
    !integer(result.credits, 2147483647) ||
    !integer(result.PkLevel, 2147483647) ||
    [result.PkCount, result.PkTime].some(
      (n) => n !== null && (!Number.isInteger(n) || n < -2147483648 || n > 2147483647),
    ) ||
    !integer(result.Resets, 2147483647) ||
    !integer(result.GrandResets, 2147483647) ||
    !integer(result.Money, hero.Money) ||
    !integer(result.LevelUpPoint, result.ok ? 65535 : 2147483647) ||
    ["Strength", "Dexterity", "Vitality", "Energy"].some((key) => !integer(result[key], 32767)) ||
    ["Life", "Mana", "MaxLife", "MaxMana"].some(
      (key) => !Number.isFinite(result[key]) || result[key] < 0 || result[key] > 2147483647,
    )
  )
    throw Error("Invalid reset command reply");
  if (result.ok) {
    if (
      (result.PkLevel !== hero.PkLevel && (result.PkLevel !== 3 || result.PkCount !== 0 || result.PkTime !== 0)) ||
      result.cLevel !== 1 ||
      result.Experience !== 0 ||
      (grand ? result.GrandResets < 1 : result.Resets < 1) ||
      result.MaxLife <= 0 ||
      result.MaxLife > 65535 ||
      result.MaxMana > 65535 ||
      result.Life <= 0 ||
      result.Life > Math.min(hero.Life, result.MaxLife) ||
      result.Mana > Math.min(hero.Mana, result.MaxMana)
    )
      throw Error("Invalid reset snapshot");
  } else if (stateFields.some((key) => result[key] !== hero[key])) throw Error("Invalid refused reset mutation");
}
