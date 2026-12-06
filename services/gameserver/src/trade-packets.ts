/** Trade packets of ProtocolTrade.cpp and the web client's trade*.ts decoders. The invitation (0x36) is the only
 * server packet sent as encrypted C3; the client sends 0x36/0x3C/0x3D as encrypted C3 and 0x37/0x3A as plain C1. */
export const tradeMoneyLimit = 100_000_000;
const id = (n: number) => Number.isInteger(n) && n >= 0 && n <= 5599;
const name = (value: string) => /^[\x21-\x7e]{1,10}$/.test(value);
/** SC [0x36] PMSG_TRADE_REQUESTSEND: the requester's character name (C3 on the wire). */
export function tradeInvitationPacket(requester: string) {
  if (!name(requester)) throw Error("Invalid trade requester");
  const out = Buffer.alloc(13);
  out.set([0xc1, 13, 0x36]);
  out.write(requester, 3, "ascii");
  return out;
}
/** SC [0x37] GCTradeResponseSend, exactly 20 bytes: result, partner name, partner level (LE16) and guild number
 * (LE32). Result 0 refused, 1 trade opens, 2 partner busy, 3 you are busy. */
export function tradeResponsePacket(result: number, partner: string, level: number, guild: number) {
  if (
    !Number.isInteger(result) ||
    result < 0 ||
    result > 3 ||
    !name(partner) ||
    !Number.isInteger(level) ||
    level < 0 ||
    level > 65535 ||
    !Number.isInteger(guild) ||
    guild < -1 ||
    guild > 2147483647
  )
    throw Error("Invalid trade response");
  const out = Buffer.alloc(20);
  out.set([0xc1, 20, 0x37, result]);
  out.write(partner, 4, "ascii");
  out.writeUInt16LE(level, 14);
  out.writeInt32LE(guild, 16);
  return out;
}
/** SC [0x38]: the partner took the item in this offer cell (0..31) back. */
export function tradeOtherDelPacket(cell: number) {
  if (!Number.isInteger(cell) || cell < 0 || cell > 31) throw Error("Invalid trade cell");
  return Buffer.from([0xc1, 4, 0x38, cell]);
}
/** SC [0x39]: the partner offers an item; the four info bytes are stored bytes 0, 1, 2 and 7. */
export function tradeOtherAddPacket(cell: number, item: Buffer) {
  if (!Number.isInteger(cell) || cell < 0 || cell > 31 || item.length !== 10) throw Error("Invalid trade offer");
  return Buffer.from([0xc1, 8, 0x39, cell, item[0]!, item[1]!, item[2]!, item[7]!]);
}
/** SC [0x3A]: answer to the player's own money offer (1 accepted). */
export function tradeMoneyResultPacket(result: number) {
  if (result !== 0 && result !== 1) throw Error("Invalid trade money result");
  return Buffer.from([0xc1, 4, 0x3a, result]);
}
/** SC [0x3B]: the partner's money offer. */
export function tradeOtherMoneyPacket(money: number) {
  if (!Number.isInteger(money) || money < 0 || money > tradeMoneyLimit) throw Error("Invalid trade money");
  const out = Buffer.alloc(8);
  out.set([0xc1, 8, 0x3b]);
  out.writeUInt32LE(money, 4);
  return out;
}
/** SC [0x3C] GCTradeOkButtonSend: 0 the partner is not ready, 1 ready, 2 offer changed. */
export function tradeOkPacket(flag: number) {
  if (flag !== 0 && flag !== 1 && flag !== 2) throw Error("Invalid trade ready flag");
  return Buffer.from([0xc1, 4, 0x3c, flag]);
}
/** SC [0x3D] CGTradeResult: 0 cancelled, 1 completed, 2 an inventory had no room, 3 the request timed out. */
export function tradeResultPacket(result: number) {
  if (!Number.isInteger(result) || result < 0 || result > 3) throw Error("Invalid trade result");
  return Buffer.from([0xc1, 4, 0x3d, result]);
}
/** CS C3 C1/5/36: the target's actor index. */
export function parseTradeRequest(packet: Buffer, wireType: number) {
  if (wireType !== 0xc3 || packet.length !== 5 || packet[0] !== 0xc1 || packet[1] !== 5 || packet[2] !== 0x36)
    throw Error("Invalid trade request");
  const target = packet.readUInt16BE(3);
  if (!id(target)) throw Error("Invalid trade request target");
  return target;
}
/** CS plain C1/4/37: 1 accept, 0 decline. */
export function parseTradeAnswer(packet: Buffer, wireType: number) {
  if (
    wireType !== 0xc1 ||
    packet.length !== 4 ||
    packet[0] !== 0xc1 ||
    packet[1] !== 4 ||
    packet[2] !== 0x37 ||
    packet[3]! > 1
  )
    throw Error("Invalid trade answer");
  return packet[3] === 1;
}
/** CS plain C1/8/3A: the player's money offer (padding byte, LE32 amount). */
export function parseTradeMoney(packet: Buffer, wireType: number) {
  if (wireType !== 0xc1 || packet.length !== 8 || packet[0] !== 0xc1 || packet[1] !== 8 || packet[2] !== 0x3a)
    throw Error("Invalid trade money");
  return packet.readUInt32LE(4);
}
/** CS C3 C1/4/3C: 1 ready, 0 not ready. */
export function parseTradeReady(packet: Buffer, wireType: number) {
  if (
    wireType !== 0xc3 ||
    packet.length !== 4 ||
    packet[0] !== 0xc1 ||
    packet[1] !== 4 ||
    packet[2] !== 0x3c ||
    packet[3]! > 1
  )
    throw Error("Invalid trade ready");
  return packet[3] === 1;
}
/** CS C3 C1/3/3D. */
export function isTradeCancel(packet: Buffer, wireType: number) {
  return wireType === 0xc3 && packet.length === 3 && packet[0] === 0xc1 && packet[1] === 3 && packet[2] === 0x3d;
}
