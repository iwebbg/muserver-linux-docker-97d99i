import { quantityResult } from "./shop-packets.ts";
export interface StackResult {
  remaining: number;
  quantity: number;
}
const wire = (bytes: Buffer, at: number) => Buffer.from([bytes[at]!, bytes[at + 1]!, bytes[at + 2]!, bytes[at + 7]!]);
/** UserInventory.cpp gObjInventoryMoveItem + ProtocolItem.cpp CGInventoryItemMove.
 * A partial merge COMMITTED even though its24 result is FF. Full merge deletes
 * source28 before24. Both ACKs precede quantity2a; full24 echoes ORIGINAL item4.
 * Validate the private peer's exact byte delta before writing any packet. */
export function inventoryStackPackets(
  before: Buffer,
  after: Buffer,
  source: number,
  destination: number,
  expected: Buffer,
  result: StackResult,
): Buffer[] {
  if (
    before.length !== 760 ||
    after.length !== 760 ||
    expected.length !== 4 ||
    ![source, destination].every((slot) => Number.isInteger(slot) && slot >= 12 && slot < 76) ||
    source === destination ||
    !result ||
    !Number.isInteger(result.remaining) ||
    !Number.isInteger(result.quantity)
  )
    throw Error("Invalid stack result");
  const at = source * 10,
    to = destination * 10,
    definition = before[at]! | ((before[at + 7]! & 128) << 1),
    targetDefinition = before[to]! | ((before[to + 7]! & 128) << 1),
    maximum = definition >= 448 && definition <= 456 ? 3 : [135, 143].includes(definition) ? 255 : 0,
    amount = result.quantity - before[to + 2]!;
  if (
    !wire(before, at).equals(expected) ||
    maximum === 0 ||
    targetDefinition !== definition ||
    before[at + 1] !== 0 ||
    before[to + 1] !== 0 ||
    (before[at + 7]! & 127) !== 0 ||
    (before[to + 7]! & 127) !== 0 ||
    before[at + 2]! < 1 ||
    before[to + 2]! < 1 ||
    before[to + 2]! >= maximum ||
    amount < 1 ||
    amount !== Math.min(before[at + 2]!, maximum - before[to + 2]!) ||
    result.quantity > maximum ||
    result.remaining !== before[at + 2]! - amount ||
    result.remaining < 0
  )
    throw Error("Invalid stack result");
  const wanted = Buffer.from(before);
  wanted[to + 2] = result.quantity;
  if (result.remaining === 0) wanted.fill(255, at, at + 10);
  else wanted[at + 2] = result.remaining;
  if (!wanted.equals(after)) throw Error("Invalid stack byte delta");
  if (result.remaining === 0)
    return [
      Buffer.from([0xc1, 5, 0x28, source, 0]),
      Buffer.from([0xc1, 9, 0x24, 0, destination, ...expected]),
      quantityResult(destination, result.quantity),
    ];
  return [
    Buffer.from([0xc1, 9, 0x24, 255, 0, 0, 0, 0, 0]),
    quantityResult(source, result.remaining),
    quantityResult(destination, result.quantity),
  ];
}
