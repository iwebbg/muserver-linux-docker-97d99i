/** Party packets of ProtocolParty.cpp/PartyClass.cpp and the web client's party-*.ts decoders. Server
 * packets are plain C1; the client sends 0x40/0x41 as encrypted C3 and 0x42/0x43 as plain C1. */
const id = (n: number) => Number.isInteger(n) && n >= 0 && n <= 5599;
export interface PartyRow {
  readonly name: string;
  readonly slot: number;
  readonly map: number;
  readonly x: number;
  readonly y: number;
  readonly life: number;
  readonly maxLife: number;
}
/** SC [0x40] PMSG_PARTYREQUESTSEND: the inviter's actor index. */
export function partyRequestPacket(inviter: number) {
  if (!id(inviter)) throw Error("Invalid party inviter");
  return Buffer.from([0xc1, 5, 0x40, inviter >>> 8, inviter & 255]);
}
/** GCResultSend(0x41): 0 refused/cancelled, 1 declined, 2 party full, 3 target gone, 4 target already in a
 * party (or answered by a vanished peer), 5 level gap too large. */
export function partyResultPacket(code: number) {
  if (!Number.isInteger(code) || code < 0 || code > 5) throw Error("Invalid party result");
  return Buffer.from([0xc1, 4, 0x41, code]);
}
/** SC [0x42] PMSG_PARTYLISTCOUNT + 0x18-byte PMSG_PARTYLIST rows (padding at +14/+15). */
export function partyRosterPacket(rows: readonly PartyRow[]) {
  if (rows.length > 5) throw Error("Invalid party roster");
  const out = Buffer.alloc(5 + rows.length * 24);
  out.set([0xc1, out.length, 0x42, rows.length ? 1 : 0, rows.length]);
  rows.forEach((row, i) => {
    const at = 5 + i * 24;
    if (
      !/^[\x21-\x7e]{1,10}$/.test(row.name) ||
      ![row.slot, row.map, row.x, row.y].every((n) => Number.isInteger(n) && n >= 0 && n <= 255)
    )
      throw Error("Invalid party row");
    out.write(row.name, at, "ascii");
    out[at + 10] = row.slot;
    out[at + 11] = row.map;
    out[at + 12] = row.x;
    out[at + 13] = row.y;
    out.writeInt32LE(Math.min(2147483647, Math.max(0, Math.trunc(row.life))), at + 16);
    out.writeInt32LE(Math.min(2147483647, Math.max(0, Math.trunc(row.maxLife))), at + 20);
  });
  return out;
}
/** GCPartyDelUserSend: this client is no longer in a party. */
export function partyRemovedPacket() {
  return Buffer.from([0xc1, 3, 0x43]);
}
/** PartyMemberLifeSend: one byte per member, high nibble the slot, low nibble the life in tenths. */
export function partyLifePacket(rows: readonly { slot: number; life: number; maxLife: number }[]) {
  const out = Buffer.alloc(4 + rows.length);
  out.set([0xc1, out.length, 0x44, rows.length]);
  rows.forEach((row, i) => {
    if (!Number.isInteger(row.slot) || row.slot < 0 || row.slot > 4) throw Error("Invalid party life row");
    // (BYTE)(int)(Life / (MaxLife / 10.0f)) & 0x0F, in float32.
    const tenths = row.maxLife > 0 ? Math.trunc(Math.fround(row.life / Math.fround(row.maxLife / 10))) & 0x0f : 0;
    out[4 + i] = (row.slot << 4) | tenths;
  });
  return out;
}
/** CS C3 C1/5/40: invitee actor index. */
export function parsePartyRequest(packet: Buffer, wireType: number) {
  if (wireType !== 0xc3 || packet.length !== 5 || packet[0] !== 0xc1 || packet[1] !== 5 || packet[2] !== 0x40)
    throw Error("Invalid party request");
  const target = packet.readUInt16BE(3);
  if (!id(target)) throw Error("Invalid party request target");
  return target;
}
/** CS C3 C1/6/41: answer (0 decline, 1 accept) and inviter actor index. */
export function parsePartyAnswer(packet: Buffer, wireType: number) {
  if (
    wireType !== 0xc3 ||
    packet.length !== 6 ||
    packet[0] !== 0xc1 ||
    packet[1] !== 6 ||
    packet[2] !== 0x41 ||
    packet[3]! > 1
  )
    throw Error("Invalid party answer");
  const inviter = packet.readUInt16BE(4);
  if (!id(inviter)) throw Error("Invalid party answer inviter");
  return { accept: packet[3] === 1, inviter };
}
/** CS plain C1/3/42. */
export function isPartyRosterRequest(packet: Buffer, wireType: number) {
  return wireType === 0xc1 && packet.length === 3 && packet[0] === 0xc1 && packet[1] === 3 && packet[2] === 0x42;
}
/** CS plain C1/4/43: party slot to remove (0..4). */
export function parsePartyRemove(packet: Buffer, wireType: number) {
  if (
    wireType !== 0xc1 ||
    packet.length !== 4 ||
    packet[0] !== 0xc1 ||
    packet[1] !== 4 ||
    packet[2] !== 0x43 ||
    packet[3]! > 4
  )
    throw Error("Invalid party removal");
  return packet[3]!;
}
