import { testItem } from "./item-fixtures.ts";
export function stackInventory(sourceQuantity = 2, targetQuantity = 2, definition = 449) {
  const bytes = Buffer.alloc(760, 255),
    source = testItem(definition, 0),
    target = testItem(definition, 0),
    other = testItem(definition === 449 ? 450 : definition === 135 ? 143 : 135, 0);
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
