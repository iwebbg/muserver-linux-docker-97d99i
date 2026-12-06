import { reasonOnly, type Messages } from "./config/messages.ts";
import type { Hero } from "./character-packets.ts";
/** protocol.cpp GCPkLevelSend / protocol.h PMSG_PKLEVEL. Golden actor4800:
 * c107f30812c003. C1 plain output, index big-endian, PK byte. */
export function pkLevelPacket(id: number, level: number) {
  if (!Number.isInteger(id) || id < 0 || id > 65535 || !Number.isInteger(level) || level < 0 || level > 6)
    throw Error("Invalid PK level packet");
  return Buffer.from([0xc1, 7, 0xf3, 8, id >>> 8, id & 255, level]);
}
/** DTData/Messages.ini MSG26..31; the VIP and price-limit refusals have no DarksTeam text. */
export function pkClearMessage(reason: string, messages: Messages, limit: number | null = null) {
  const needed = () => {
    if (!Number.isSafeInteger(limit) || limit! < 0) throw Error("Invalid PK clear limit");
    return limit!;
  };
  switch (reason) {
    case "cleared":
      return messages.text(31);
    case "disabled":
      return messages.text(26);
    case "level":
      return messages.text(27, needed());
    case "gm":
      return messages.text(29);
    case "vip":
      return "Only VIP players can use the pkclear command.";
    case "no_kills":
      return messages.text(30);
    case "money":
      return messages.text(28, needed());
    case "price_limit":
      return "PK clear price exceeds the supported Zen limit.";
    default:
      throw Error("Invalid PK clear reason");
  }
}
export function validatePkClearReply(hero: Hero, result: any, revision: number) {
  pkClearMessage(result?.reason, reasonOnly, result?.limit ?? 0);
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
