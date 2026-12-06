import type { Messages } from "./config/messages.ts";
/** ProtocolChat.cpp PChatProc: C1/00 name10,text<=59,NUL, rolling input.
 * Supplied name is ignored; the selected actor owns the operation. */
export function commandText(packet: Buffer): string {
  if (packet[0] !== 0xc1 || packet[1] !== packet.length || packet[2] !== 0 || packet.length < 15 || packet.length > 73)
    throw Error("Invalid command chat framing");
  const end = packet.indexOf(0, 13);
  if (
    end < 14 ||
    end > 72 ||
    packet.subarray(end + 1).some((b) => b !== 0) ||
    !packet.subarray(13, end).every((b) => b >= 32 && b <= 126)
  )
    throw Error("Invalid command text");
  return packet.toString("ascii", 13, end);
}
export function vaultCommand(
  packet: Buffer,
  syntax = "/vault",
): { kind: "select"; bank: number } | { kind: "usage" | "unsupported" } {
  const text = commandText(packet);
  if (text !== syntax && !text.startsWith(syntax + " ")) return { kind: "unsupported" };
  const match = /^ ([1-9]|10)$/.exec(text.slice(syntax.length));
  return match ? { kind: "select", bank: Number(match[1]) } : { kind: "usage" };
}
/** ProtocolChat.cpp GCServerMsgStringSend, type1; client decodeSystemNotice.
 * Example OK: c1070d014f4b00. */
export function commandNotice(text: string) {
  if (!/^[\x20-\x7e]{1,120}$/.test(text)) throw Error("Invalid command notice");
  const packet = Buffer.alloc(5 + text.length);
  packet.set([0xc1, packet.length, 0x0d, 1]);
  packet.write(text, 4, "ascii");
  return packet;
}
/** DTData/Messages.ini MSG115..123; the vault, already-selected and VIP refusals have no DarksTeam text. */
export function vaultCommandMessage(
  reason: string,
  bank: number,
  messages: Messages,
  limit: number | null = null,
  syntax = "/vault",
) {
  const needed = () => {
    if (!Number.isSafeInteger(limit) || limit! < 0) throw Error("Invalid vault command limit");
    return limit!;
  };
  switch (reason) {
    case "selected":
      return messages.text(123, bank);
    case "already_selected":
      return `Vault number ${bank} is already selected.`;
    case "disabled":
      return messages.text(115);
    case "level":
      return messages.text(116, needed());
    case "money":
      return messages.text(117, needed());
    case "gm":
      return messages.text(118);
    case "vip":
      return "Only VIP players can use the vault command.";
    case "resets":
      return messages.text(119, needed());
    case "credits":
      return messages.text(120, needed());
    case "bank_limit":
      return messages.text(121).replace("/vault", syntax); // the operator-configured command name
    default:
      throw Error("Invalid vault command result");
  }
}
