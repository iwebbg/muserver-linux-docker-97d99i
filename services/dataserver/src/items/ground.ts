import { storedInventory } from "./inventory.ts";
import type { ItemCatalog } from "./catalog.ts";
/** Ordinary ground transfer only: protected valuables, boxes/quests and
 * unresolved client geometry never become a cosmetic successful drop. */
export function dropGroundItem(bytes: Buffer, catalog: ItemCatalog, slot: number) {
  const rows = storedInventory(bytes, catalog);
  if (rows.some((r) => r.definition === 389)) throw Error("unresolved_client_footprint");
  const row = rows.find((r) => r.slot === slot);
  if (!row) throw Error("empty_slot");
  const b = row.bytes,
    gear = row.metadata.group <= 11,
    plainPotion = row.definition >= 448 && row.definition <= 458 && b[1] === 0 && (b[7]! & 127) === 0,
    ordinaryBag =
      row.metadata.group >= 12 &&
      !(row.definition >= 448 && row.definition <= 458) &&
      ![
        384, 385, 386, 387, 388, 389, 390, 399, 416, 417, 418, 419, 435, 459, 461, 462, 463, 464, 471, 472, 473, 474,
      ].includes(row.definition);
  if (
    (!gear && !plainPotion && !ordinaryBag) ||
    b[7]! & 63 ||
    (gear && ((b[1]! >> 3) & 15) > 4) ||
    (slot < 12 && (slot > 6 || !gear || b[1]! & 128)) ||
    (plainPotion && b[2] === 0)
  )
    throw Error("unsupported_ground_item");
  const next = Buffer.from(bytes);
  next.fill(255, slot * 10, slot * 10 + 10);
  return {
    Inventory: next.toString("hex"),
    item: b.toString("hex"),
    reserved: !(plainPotion || row.definition === 135 || row.definition === 143),
  };
}
/** UserInventory gObjInventoryInsertItemTemp scans row then column. No stack
 * merging: that branch is commented out in the supplied pickup handler. */
export function pickupGroundItem(bytes: Buffer, catalog: ItemCatalog, item: Buffer) {
  if (item.length !== 10) throw Error("invalid_item");
  const probe = Buffer.alloc(760, 255);
  item.copy(probe, 120);
  const incoming = storedInventory(probe, catalog)[0];
  if (!incoming) throw Error("invalid_item");
  if (incoming.definition === 389) throw Error("unresolved_client_footprint");
  // Quest/Archangel ownership needs its dedicated event/quest handler.
  if ([435, 471, 472, 473, 474].includes(incoming.definition)) throw Error("unsupported_ground_item");
  const rows = storedInventory(bytes, catalog);
  if (rows.some((r) => r.definition === 389)) throw Error("unresolved_client_footprint");
  const definition = item[0]! | ((item[7]! & 128) << 1),
    metadata = catalog.definitions.get(definition)!;
  const occupied = new Set<number>();
  for (const row of rows)
    if (row.slot >= 12) {
      const x = (row.slot - 12) % 8,
        y = Math.floor((row.slot - 12) / 8);
      for (let dy = 0; dy < row.metadata.height; dy++)
        for (let dx = 0; dx < row.metadata.width; dx++) occupied.add((y + dy) * 8 + x + dx);
    }
  for (let y = 0; y < 8; y++)
    for (let x = 0; x < 8; x++) {
      if (x + metadata.width > 8 || y + metadata.height > 8) continue;
      let free = true;
      for (let dy = 0; dy < metadata.height; dy++)
        for (let dx = 0; dx < metadata.width; dx++) if (occupied.has((y + dy) * 8 + x + dx)) free = false;
      if (!free) continue;
      const slot = 12 + y * 8 + x,
        next = Buffer.from(bytes);
      item.copy(next, slot * 10);
      storedInventory(next, catalog);
      return { slot, Inventory: next.toString("hex") };
    }
  throw Error("inventory_full");
}
