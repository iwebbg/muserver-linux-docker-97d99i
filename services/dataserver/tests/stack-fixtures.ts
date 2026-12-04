import { testItem } from "./item-fixtures.ts";
export function stackInventory(sourceQuantity = 2, targetQuantity = 2) {
  const bytes = Buffer.alloc(760, 255),
    source = testItem(449, 0),
    target = testItem(449, 0),
    other = testItem(450, 0);
  source[2] = sourceQuantity;
  target[2] = targetQuantity;
  other[2] = 1;
  target[8] = 0xb6;
  target[9] = 0x6b;
  source.copy(bytes, 120);
  target.copy(bytes, 130);
  other.copy(bytes, 140);
  return bytes;
}
