export function testItem(definition: number, serial: number, flags = 0, options = 0) {
  const bytes = Buffer.alloc(10);
  bytes[0] = definition & 255;
  bytes[1] = flags;
  bytes[2] = 20;
  bytes.writeUInt32BE(serial, 3);
  bytes[7] = (definition >= 256 ? 128 : 0) | options;
  bytes[8] = 0xa5;
  bytes[9] = 0x5a;
  return bytes;
}
export function testInventory(staffFlags = 0) {
  const bytes = Buffer.alloc(760, 255);
  testItem(160, 0x11223344, staffFlags).copy(bytes, 120);
  testItem(449, 0).copy(bytes, 160);
  testItem(226, 0x55667788).copy(bytes, 440);
  return bytes;
}
