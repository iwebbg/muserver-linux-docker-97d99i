import { type Hero, inventoryMoveResult } from "./character-packets.ts";
/** ProtocolNpc.cpp CGTalkRequestRecv: result0 plus4 bytes. */
export const shopTalk = () => Buffer.from([0xc1, 8, 0x30, 0, 0, 0, 0, 0]);
export function shopItems(items: { slot: number; item: string }[]) {
  if (!Array.isArray(items) || items.length > 120) throw Error("Invalid shop stock");
  const out = Buffer.alloc(6 + items.length * 5),
    seen = new Set<number>();
  out[0] = 0xc2;
  out.writeUInt16BE(out.length, 1);
  out[3] = 0x31;
  out[5] = items.length;
  items.forEach((item, i) => {
    if (
      !Number.isInteger(item.slot) ||
      item.slot < 0 ||
      item.slot >= 120 ||
      seen.has(item.slot) ||
      !/^[a-f0-9]{8}$/.test(item.item)
    )
      throw Error("Invalid shop row");
    seen.add(item.slot);
    out[6 + i * 5] = item.slot;
    Buffer.from(item.item, "hex").copy(out, 7 + i * 5);
  });
  return out;
}
/** FF also acknowledges a committed merge: quantity/balance are separate packets. */
export function purchaseResult(hero: Hero, slot: number, ok: boolean) {
  const out = Buffer.alloc(8);
  out.set([0xc1, 8, 0x32, ok ? slot : 255]);
  if (ok && slot !== 255) inventoryMoveResult(hero, slot, true).subarray(5, 9).copy(out, 4);
  return out;
}
export function saleResult(money: number, ok: boolean) {
  const out = Buffer.from([0xc1, 8, 0x33, ok ? 1 : 0, 0, 0, 0, 0]);
  if (ok) out.writeUInt32LE(money, 4);
  return out;
}
export function moneyResult(money: number) {
  const out = Buffer.from([0xc1, 8, 0x22, 0xfe, 0, 0, 0, 0]);
  out.writeUInt32BE(money, 4);
  return out;
}

/** protocol.cpp GCItemDurSend, flag0 for shop quantity additions. */
export function quantityResult(slot: number, quantity: number) {
  if (
    !Number.isInteger(slot) ||
    slot < 12 ||
    slot >= 76 ||
    !Number.isInteger(quantity) ||
    quantity < 1 ||
    quantity > 255
  )
    throw Error("Invalid quantity update");
  return Buffer.from([0xc1, 6, 0x2a, slot, quantity, 0]);
}
