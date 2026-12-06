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
/** First-generation wings (12/0..2, ids 384..386) in the wing slot (7) with no skill, excellent bits or
 * out-of-range level/option. Same rule as the gameserver combat profile; second-generation wings stay unsupported. */
export function plainWing(row: { slot: number; bytes: Buffer; metadata: { id: number } }) {
  return (
    row.slot === 7 &&
    row.metadata.id >= 384 &&
    row.metadata.id <= 386 &&
    !(row.bytes[1]! & 128) &&
    !(row.bytes[7]! & 63) &&
    ((row.bytes[1]! >> 3) & 15) <= 11 &&
    (row.bytes[1]! & 3) + (row.bytes[7]! & 64 ? 4 : 0) <= 4
  );
}
