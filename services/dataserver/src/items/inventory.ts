import { plainHelper, plainWing, plainWingItem } from "./helper.ts";
import type { ItemCatalog, ItemDefinition } from "./catalog.ts";
export interface Wearer {
  Class: number;
  /** Character level; the wing level requirement is skipped when absent. */
  cLevel?: number;
  Strength: number;
  Dexterity: number;
}
export interface StoredItem {
  slot: number;
  definition: number;
  bytes: Buffer;
  metadata: Readonly<ItemDefinition>;
}
export function wireItem(bytes: Buffer) {
  return Buffer.from([bytes[0]!, bytes[1]!, bytes[2]!, bytes[7]!]);
}
export function storedInventory(bytes: Buffer, catalog: ItemCatalog): StoredItem[] {
  return storedContainer(bytes, catalog, 12, 76, 8);
}
export function storedWarehouse(bytes: Buffer, catalog: ItemCatalog): StoredItem[] {
  return storedContainer(bytes, catalog, 0, 120, 15);
}
function storedContainer(
  bytes: Buffer,
  catalog: ItemCatalog,
  first: number,
  slots: number,
  height: number,
): StoredItem[] {
  if (bytes.length !== slots * 10) throw Error("inventory_size");
  const rows: StoredItem[] = [],
    occupied = new Set<number>(),
    serials = new Set<number>();
  for (let slot = 0; slot < slots; slot++) {
    const item = Buffer.from(bytes.subarray(slot * 10, slot * 10 + 10)),
      definition = item[0]! | ((item[7]! & 128) << 1);
    if (definition === 511) continue;
    const metadata = catalog.definitions.get(definition);
    if (!metadata || definition === 255 || definition === 463) throw Error("unknown_item");
    if (metadata.serial) {
      const serial = item.readUInt32BE(3);
      if (serial !== 0 && serial !== 0xffffffff) {
        if (serials.has(serial)) throw Error("duplicate_serial");
        serials.add(serial);
      }
    }
    const row = { slot, definition, bytes: item, metadata };
    if (slot >= first)
      for (const cell of footprint(slot, metadata, first, height)) {
        if (occupied.has(cell)) throw Error("overlapping_inventory");
        occupied.add(cell);
      }
    rows.push(row);
  }
  return rows;
}
function footprint(slot: number, item: Readonly<ItemDefinition>, first = 12, height = 8) {
  const x = (slot - first) % 8,
    y = Math.floor((slot - first) / 8);
  if (x < 0 || y < 0 || x + item.width > 8 || y + item.height > height) throw Error("grid_bounds");
  return Array.from(
    { length: item.width * item.height },
    (_, i) => (y + Math.floor(i / item.width)) * 8 + x + (i % item.width),
  );
}
/** First equip slice: ordinary0..6 only. Bonus-bearing excellent/skill/accessory
 * equipment is refused until its server effects exist, never acknowledged cosmetically. */
function equipmentFits(rows: StoredItem[], moving: StoredItem, target: number, wearer: Wearer) {
  const helper = target === 8 && plainHelper({ slot: target, bytes: moving.bytes, metadata: moving.metadata });
  const wing = target === 7 && moving.metadata.group === 12 && plainWingItem(moving);
  if (
    (!helper && !wing && (target > 6 || moving.metadata.group > 11)) ||
    ![0, 1, 16, 17, 32, 33, 48].includes(wearer.Class)
  )
    return false;
  if (!wing && (moving.bytes[1]! & 128 || moving.bytes[7]! & 63)) return false;
  // UserInventory.cpp gObjIsItemEquipable: wings (12/0..6) check only the character level.
  if (wing && !(Number.isInteger(wearer.cLevel) ? wearer.cLevel! >= moving.metadata.requiredLevel : true)) return false;
  const base = wearer.Class >> 4,
    evolved = wearer.Class & 1,
    allowed = moving.metadata.classes[base] ?? 0;
  if (allowed === 0 || (allowed > 1 && allowed !== evolved + 1)) return false;
  const part = moving.metadata.group <= 5 ? 0 : moving.metadata.group === 6 ? 1 : moving.metadata.group - 5;
  if (target !== part && !(target <= 1 && part <= 1)) return false;
  const level = (moving.bytes[1]! >> 3) & 15,
    attributes = moving.metadata;
  const required = (factor: number) =>
    factor ? Math.trunc((factor * (attributes.level + level * 3)) / 100) * 3 + 20 : 0;
  const additional = (moving.bytes[1]! & 3) + ((moving.bytes[7]! >> 6) & 1) * 4;
  // CItem::Convert adds4 Strength per additional-option unit after its integer base formula.
  if (
    !wing &&
    (!Number.isFinite(wearer.Strength) ||
      !Number.isFinite(wearer.Dexterity) ||
      wearer.Strength < required(attributes.strength) + additional * 4 ||
      wearer.Dexterity < required(attributes.agility))
  )
    return false;
  if (target <= 1) {
    const other = rows.find((row) => row.slot === 1 - target && row.slot !== moving.slot);
    const ammo = (item: StoredItem) => item.definition === 135 || item.definition === 143;
    if (moving.metadata.twoHanded && other && !ammo(other)) return false;
    if (other?.metadata.twoHanded && !ammo(moving)) return false;
  }
  return true;
}
export function moveInventory(
  bytes: Buffer,
  catalog: ItemCatalog,
  wearer: Wearer,
  source: number,
  destination: number,
  expected: Buffer,
) {
  const refused = (reason: string) => ({ ok: false, reason, Inventory: bytes.toString("hex") });
  if (
    ![source, destination].every((n) => Number.isInteger(n) && n >= 0 && n < 76) ||
    source === destination ||
    expected.length !== 4
  )
    return refused("invalid_slots");
  let rows: StoredItem[];
  try {
    rows = storedInventory(bytes, catalog);
  } catch {
    return refused("invalid_inventory");
  }
  const moving = rows.find((row) => row.slot === source);
  if (!moving || !wireItem(moving.bytes).equals(expected)) return refused("source_changed");
  // The actual client's12/5 wing footprint differs from the DarksTeam script.
  if (rows.some((row) => row.definition === 389)) return refused("unresolved_client_footprint");
  if (
    source < 12 &&
    !plainHelper({ slot: source, bytes: moving.bytes, metadata: moving.metadata }) &&
    !plainWing({ slot: source, bytes: moving.bytes, metadata: moving.metadata }) &&
    (source > 6 || moving.metadata.group > 11 || moving.bytes[1]! & 128 || moving.bytes[7]! & 63)
  )
    return refused("unsupported_equipment_effects");
  const destinationItem = rows.find((row) => row.slot === destination);
  if (destinationItem) {
    // UserInventory.cpp gObjInventoryMoveItem: potions cap at3, bolts/arrows
    // at255. Keep this slice to plain level0 nonserialized bag stacks.
    const maximum =
      moving.definition >= 448 && moving.definition <= 456 ? 3 : [135, 143].includes(moving.definition) ? 255 : 0;
    if (
      source >= 12 &&
      destination >= 12 &&
      maximum > 0 &&
      moving.definition === destinationItem.definition &&
      !moving.metadata.serial &&
      moving.metadata.width === 1 &&
      moving.metadata.height === 1 &&
      moving.bytes[1] === 0 &&
      destinationItem.bytes[1] === 0 &&
      (moving.bytes[7]! & 127) === 0 &&
      (destinationItem.bytes[7]! & 127) === 0 &&
      moving.bytes[2]! > 0 &&
      destinationItem.bytes[2]! > 0 &&
      destinationItem.bytes[2]! < maximum
    ) {
      const amount = Math.min(moving.bytes[2]!, maximum - destinationItem.bytes[2]!),
        remaining = moving.bytes[2]! - amount,
        quantity = destinationItem.bytes[2]! + amount,
        next = Buffer.from(bytes);
      next[destination * 10 + 2] = quantity;
      if (remaining === 0) next.fill(255, source * 10, source * 10 + 10);
      else next[source * 10 + 2] = remaining;
      return { ok: true, reason: "stacked", Inventory: next.toString("hex"), merge: { remaining, quantity } };
    }
    return refused("occupied_destination");
  }
  if (destination < 12) {
    if (!equipmentFits(rows, moving, destination, wearer)) return refused("equipment_requirements");
  } else {
    let target: number[];
    try {
      target = footprint(destination, moving.metadata);
    } catch {
      return refused("grid_bounds");
    }
    const occupied = new Set<number>();
    for (const row of rows)
      if (row.slot >= 12 && row.slot !== source)
        for (const cell of footprint(row.slot, row.metadata)) occupied.add(cell);
    if (target.some((cell) => occupied.has(cell))) return refused("occupied_destination");
  }
  const next = Buffer.from(bytes);
  next.fill(255, source * 10, source * 10 + 10);
  moving.bytes.copy(next, destination * 10);
  return { ok: true, reason: "moved", Inventory: next.toString("hex") };
}
