/** Plain pet/mount in the helper slot (8): Guardian Angel/Satan/Unilia/Dinorant with no level, luck,
 * option or excellent bits. Same rule as the gameserver combat profile (wornHelper). */
export function plainHelper(row: { slot: number; bytes: Buffer; metadata: { id: number } }, allowAngel = true) {
  return (
    row.slot === 8 &&
    row.metadata.id >= (allowAngel ? 416 : 417) &&
    row.metadata.id <= 419 &&
    (row.bytes[1]! & 0x7f) === 0 &&
    (row.bytes[7]! & 0x7f) === 0
  );
}
/** A supported wing item (12/0..6, ids 384..390) with no skill bit, an in-range level/option and no excellent
 * bits; the second-generation wings (387..390) may also carry 0x20 (the bit that picks their additional option)
 * and 0x01/0x02/0x04 (max life, max mana, +1% damage; the last has no effect in the source). */
export function plainWingItem(row: { bytes: Buffer; metadata: { id: number } }) {
  const id = row.metadata.id,
    flags = row.bytes[7]! & 63;
  return (
    id >= 384 &&
    id <= 390 &&
    !(row.bytes[1]! & 128) &&
    (flags === 0 || (id >= 387 && (flags & ~0x27) === 0)) &&
    ((row.bytes[1]! >> 3) & 15) <= 11 &&
    (row.bytes[1]! & 3) + (row.bytes[7]! & 64 ? 4 : 0) <= 4
  );
}
/** A supported wing in the wing slot (7). */
export function plainWing(row: { slot: number; bytes: Buffer; metadata: { id: number } }) {
  return row.slot === 7 && plainWingItem(row);
}
