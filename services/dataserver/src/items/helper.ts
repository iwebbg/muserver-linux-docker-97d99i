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
