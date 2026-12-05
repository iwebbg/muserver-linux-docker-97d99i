import type { Hero } from "./character-packets.ts";
export function resetCommand(text: string, syntax = "/reset"): "reset" | "usage" | "unsupported" {
  return text === syntax ? "reset" : text.startsWith(syntax + " ") ? "usage" : "unsupported";
}
export function resetCommandMessage(reason: string, grand = false): string {
  const action = grand ? "grand reset" : "reset",
    label = grand ? "Grand Reset" : "Reset";
  switch (reason) {
    case "reset":
      if (grand) throw Error("Invalid reset mode");
      return "You have been successfully resetted."; // DTData Messages.ini MSG308
    case "grand_reset":
      if (!grand) throw Error("Invalid reset mode");
      return "You have successfully completed a grand reset.";
    case "resets":
      return "You do not have enough resets for a grand reset.";
    case "disabled":
      return `${label} command is currently disabled.`;
    case "level":
      return `Your level is too low to ${action}.`;
    case "money":
      return `Not enough Zen to ${action}.`;
    case "reset_limit":
      return `You have reached the maximum possible ${grand ? "grand resets" : "resets"}.`;
    case "equipment":
      return "Please remove your equipment first.";
    case "inventory":
      return "Please empty your inventory.";
    case "dead":
      return `You cannot ${action} while dead.`;
    case "no_rule":
      return `No ${action} rule applies to your character.`;
    case "ambiguous_rule":
      return `More than one ${action} rule applies to your character.`;
    case "unsupported_policy":
      return `This ${action} policy is not supported yet.`;
    case "numeric_limit":
      return `${label} would exceed a supported character or account limit.`;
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
  resetCommandMessage(result?.reason, grand);
  const integer = (n: unknown, max: number): n is number =>
    typeof n === "number" && Number.isInteger(n) && n >= 0 && n <= max;
  if (![0, 1, 2].includes(result?.inventoryClear) || (!result?.ok && result.inventoryClear !== 0))
    throw Error("Invalid reset inventory policy");
  const expectedInventory = Buffer.from(hero.Inventory, "hex");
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
