import type { Hero } from "./character-packets.ts";
/** protocol.cpp GCPkLevelSend / protocol.h PMSG_PKLEVEL. Golden actor4800:
 * c107f30812c003. C1 plain output, index big-endian, PK byte. */
export function pkLevelPacket(id: number, level: number) {
  if (!Number.isInteger(id) || id < 0 || id > 65535 || !Number.isInteger(level) || level < 0 || level > 6)
    throw Error("Invalid PK level packet");
  return Buffer.from([0xc1, 7, 0xf3, 8, id >>> 8, id & 255, level]);
}
export function pkClearMessage(reason: string) {
  switch (reason) {
    case "cleared":
      return "You have been successfully cleared."; // source MSG31
    case "disabled":
      return "PKClear command is currently disabled.";
    case "level":
      return "Your level is too low for the pkclear command.";
    case "gm":
      return "Only Game Masters can use the pkclear command.";
    case "vip":
      return "Only VIP players can use the pkclear command.";
    case "no_kills":
      return "You dont have any kills.";
    case "money":
      return "Not enough Zen for the pkclear command.";
    case "price_limit":
      return "PK clear price exceeds the supported Zen limit.";
    default:
      throw Error("Invalid PK clear reason");
  }
}
export function validatePkClearReply(hero: Hero, result: any, revision: number) {
  pkClearMessage(result?.reason);
  if (
    typeof result?.ok !== "boolean" ||
    result.ok !== (result.reason === "cleared") ||
    result.Inventory !== hero.Inventory ||
    result.revision !== revision + (result.ok ? 1 : 0) ||
    !Number.isInteger(result.Money) ||
    result.Money < 0 ||
    result.Money > hero.Money ||
    !Number.isInteger(result.PkLevel) ||
    result.PkLevel < 0 ||
    result.PkLevel > 6 ||
    [result.PkCount, result.PkTime].some(
      (n) => n !== null && (!Number.isInteger(n) || n < -2147483648 || n > 2147483647),
    )
  )
    throw Error("Invalid PK clear reply");
  if (
    result.ok
      ? hero.PkLevel <= 3 || result.PkLevel !== 3 || result.PkCount !== 0 || result.PkTime !== 0
      : result.PkLevel !== hero.PkLevel || result.Money !== hero.Money
  )
    throw Error("Invalid PK clear mutation");
}
