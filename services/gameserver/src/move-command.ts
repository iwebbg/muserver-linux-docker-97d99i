import type { MoveDestination } from "./config/move-system.ts";
import type { Messages } from "./config/messages.ts";
/** "/move <name>": the name is matched case-insensitively against config/commands/MoveSystem.json. */
export function moveCommand(
  text: string,
  syntax: string,
  table: ReadonlyMap<string, MoveDestination>,
): { kind: "move"; destination: MoveDestination } | { kind: "usage" } | { kind: "unsupported" } {
  if (text !== syntax && !text.startsWith(syntax + " ")) return { kind: "unsupported" };
  const destination = table.get(text.slice(syntax.length).trim().toLowerCase());
  return destination && /^ \S+$/.test(text.slice(syntax.length)) ? { kind: "move", destination } : { kind: "usage" };
}
const id = (inventory: string, slot: number) => {
  const bytes = Buffer.from(inventory.slice(slot * 20, slot * 20 + 20), "hex");
  return bytes[0]! | ((bytes[7]! & 128) << 1);
};
/** The riding, wing and transformation rules of UserGate.cpp gObjMoveGate, applied to the destination map:
 * Atlans (7) refuses Uniria and Dinorant (MSG197); Icarus (10) needs wings or a Dinorant and refuses Uniria
 * (MSG200 "riding uniria" / MSG198); a transformation ring refuses every /move (MSG199). Returns the message id or 0. */
export function moveRefusal(inventory: string, map: number) {
  const helper = id(inventory, 8),
    wing = id(inventory, 7),
    rings = [id(inventory, 9), id(inventory, 10)],
    uniria = 13 * 32 + 2,
    dinorant = 13 * 32 + 3;
  if (rings.includes(13 * 32 + 10)) return 199;
  if (map === 7 && (helper === uniria || helper === dinorant)) return 197;
  if (map === 10) {
    if (helper === uniria) return 200;
    if (helper !== dinorant && (wing < 12 * 32 || wing > 12 * 32 + 6)) return 198;
  }
  return 0;
}
/** A random walkable cell of the rectangle between the two corners (any order): a few random tries, then the
 * first walkable cell in row order. Null when the rectangle has none. */
export function moveCell(
  destination: Pick<MoveDestination, "map" | "x" | "y" | "x2" | "y2">,
  valid: (map: number, x: number, y: number) => boolean,
  random: () => number,
) {
  const [x0, x1] = [Math.min(destination.x, destination.x2), Math.max(destination.x, destination.x2)],
    [y0, y1] = [Math.min(destination.y, destination.y2), Math.max(destination.y, destination.y2)];
  for (let tries = 0; tries < 8; tries++) {
    const x = x0 + (random() % (x1 - x0 + 1)),
      y = y0 + (random() % (y1 - y0 + 1));
    if (valid(destination.map, x, y)) return { x, y };
  }
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (valid(destination.map, x, y)) return { x, y };
  return null;
}
/** Refusal replies of the durable charge: MSG202..205 name the missing level, zen, resets or grand resets. */
export function moveChargeMessage(reason: string, messages: Messages, limit: number | null) {
  const needed = () => {
    if (!Number.isSafeInteger(limit) || limit! < 0) throw Error("Invalid move limit");
    return limit!;
  };
  switch (reason) {
    case "level":
      return messages.text(202, needed());
    case "money":
      return messages.text(203, needed());
    case "resets":
      return messages.text(204, needed());
    case "grand_resets":
      return messages.text(205, needed());
    case "vip":
      return messages.text(196);
    default:
      throw Error("Invalid move charge reason");
  }
}
