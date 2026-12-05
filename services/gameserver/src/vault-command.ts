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
export function vaultCommand(packet: Buffer): { kind: "select"; bank: number } | { kind: "usage" | "unsupported" } {
  const text = commandText(packet);
  if (text !== "/vault" && !text.startsWith("/vault ")) return { kind: "unsupported" };
  const match = /^\/vault ([1-9]|10)$/.exec(text);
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
export function vaultCommandMessage(reason: string, bank: number) {
  switch (reason) {
    case "selected":
      return `Vault number ${bank} selected.`;
    case "already_selected":
      return `Vault number ${bank} is already selected.`;
    case "disabled":
      return "Vault command is currently disabled.";
    case "level":
      return "Your level is too low for the vault command.";
    case "money":
      return "Not enough Zen for the vault command.";
    case "bank_limit":
      return "Usage: /vault <number>.";
    default:
      throw Error("Invalid vault command result");
  }
}
