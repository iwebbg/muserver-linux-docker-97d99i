/** Legacy SQL int and DS Exp int carry the same32 bits as the character-entry DWORD.
 * DSProtocol saves Exp via %d and reads with GetInt; no public type change. */
export function unsignedExperience(value: unknown): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < -2147483648 || value > 0xffffffff)
    throw Error("Invalid experience value");
  return value >>> 0;
}
export function storedExperience(value: number): number {
  if (!Number.isInteger(value) || value < 0 || value > 0xffffffff) throw Error("Invalid unsigned experience value");
  return value | 0;
}
/** Gamemain gLevelExperience polynomial, already announced by M4 map entry.
 * Base reference builds350 entries; values above349 extend the existing curve
 * for the configured Linux maxLevel<=400, not a DarksTeam binary parity claim. */
export function experienceThreshold(level: number): number {
  if (!Number.isInteger(level) || level < 1 || level > 400) throw Error("Invalid experience level");
  const over = level - 255;
  return ((9 + level) * level * level * 10 + (level > 255 ? (9 + over) * over * over * 1000 : 0)) >>> 0;
}
