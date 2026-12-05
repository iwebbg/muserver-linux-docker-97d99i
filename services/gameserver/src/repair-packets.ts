/** Request PMSG_ITEMDURREPAIR: rolling C1/5/34 Position Requestpos.
 * protocol.cpp dispatches34 without DataEncryptCheck; C3 is also decoded.
 * ProtocolNpc.cpp ItemDurRepaire: padded int32LE Money, zero on refusal.
 * Example: durability slot12=20 then balance930:
 * c1062a0c1400 c1083400a2030000. */
export function repairResult(money = 0) {
  if (!Number.isInteger(money) || money < 0 || money > 2000000000) throw Error("Invalid repair balance");
  const out = Buffer.from([0xc1, 8, 0x34, 0, 0, 0, 0, 0]);
  out.writeUInt32LE(money, 4);
  return out;
}
export function repairedDurability(slot: number, durability: number) {
  if (
    !Number.isInteger(slot) ||
    slot < 0 ||
    slot >= 76 ||
    !Number.isInteger(durability) ||
    durability < 1 ||
    durability > 255
  )
    throw Error("Invalid repaired durability");
  return Buffer.from([0xc1, 6, 0x2a, slot, durability, 0]);
}
