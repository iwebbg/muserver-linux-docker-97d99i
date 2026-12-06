/** /gmove <name> <map> <x> <y> and /moveall <map> <x> <y>: the operands of the Game Master move commands. */
export interface GmDestination {
  readonly map: number;
  readonly x: number;
  readonly y: number;
}
const number = (text: string | undefined, max: number) =>
  text !== undefined && /^\d{1,3}$/.test(text) && Number(text) <= max ? Number(text) : null;
function destination(parts: string[]): GmDestination | null {
  const [map, x, y] = [number(parts[0], 255), number(parts[1], 255), number(parts[2], 255)];
  return parts.length === 3 && map !== null && x !== null && y !== null ? { map, x, y } : null;
}
export function parseMoveAll(text: string): GmDestination | null {
  return destination(text.split(/\s+/).filter(Boolean));
}
export function parseGmove(text: string): (GmDestination & { name: string }) | null {
  const parts = text.split(/\s+/).filter(Boolean),
    name = parts[0];
  const to = name !== undefined && /^[\x21-\x7e]{1,10}$/.test(name) ? destination(parts.slice(1)) : null;
  return name !== undefined && to ? { name, ...to } : null;
}
