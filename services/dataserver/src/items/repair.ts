import type { ItemCatalog, ItemDefinition } from "./catalog.ts";
import { equipmentDurability, equipmentPrice } from "./equipment-price.ts";
import { storedInventory } from "./inventory.ts";

/** ProtocolNpc.cpp GetNeedMoneyItemDurRepaire + CalRepairRate in zzzitem.cpp.
 * Float assignments round to binary32; square roots use double precision.
 * Covers equipment0..11, excluding quantity-bearing arrows/bolts. */
export function repairPrice(
  metadata: Readonly<ItemDefinition>,
  flags: number,
  options: number,
  durability: number,
  mode: number,
): number | null {
  if (mode !== 0 && mode !== 1) return null;
  const maximum = equipmentDurability(metadata, (flags >> 3) & 15, options & 63),
    price = equipmentPrice(metadata, flags, options, durability);
  if (!maximum || !price) return null;
  if (maximum === durability) return 0;
  let sale = Math.trunc(price.buy / 3);
  sale = sale >= 1000 ? Math.trunc(sale / 100) * 100 : sale >= 100 ? Math.trunc(sale / 10) * 10 : sale;
  const f = Math.fround,
    wear = f(1 - f(durability / maximum)),
    root = f(Math.sqrt(sale)),
    rootRoot = f(Math.sqrt(Math.sqrt(sale)));
  let gold = f(f(f(3 * root) * rootRoot) * wear);
  gold = f(gold + 1);
  if (durability === 0) gold = f(gold * f(0.4));
  if (mode === 1) gold = f(gold + f(gold * f(0.05)));
  const value = Math.trunc(gold);
  return value >= 1000 ? Math.trunc(value / 100) * 100 : value > 10 ? Math.trunc(value / 10) * 10 : value;
}

/** Repair-all follows ascending source slots and charges each affordable item.
 * The persistence layer must own the entire batch and its retry receipt. */
export function repairInventory(
  bytes: Buffer,
  money: number,
  catalog: ItemCatalog,
  level: number,
  slot: number,
  mode: number,
) {
  const refuse = (reason: string) => ({
    ok: false,
    reason,
    Inventory: bytes.toString("hex"),
    Money: money,
    repairs: [] as { slot: number; durability: number; money: number }[],
  });
  if (![0, 1].includes(mode) || !Number.isInteger(slot) || (slot !== 255 && (slot < 0 || slot >= 76)))
    return refuse("invalid_repair");
  if (!Number.isSafeInteger(money) || money < 0 || money > 2000000000) throw Error("invalid_money");
  if (mode === 1 && (!Number.isInteger(level) || level < 50)) return refuse("repair_level");
  let rows;
  try {
    rows = storedInventory(bytes, catalog);
  } catch {
    return refuse("invalid_inventory");
  }
  if (rows.some((item) => item.definition === 389)) return refuse("unresolved_client_footprint");
  const next = Buffer.from(bytes),
    repairs = [] as { slot: number; durability: number; money: number }[];
  let balance = money;
  for (const item of rows.filter((item) => slot === 255 || item.slot === slot)) {
    if (item.slot < 12 && (item.slot > 6 || item.bytes[1]! & 128 || item.bytes[7]! & 63)) continue;
    if (item.metadata.serial && [0, 0xffffffff].includes(item.bytes.readUInt32BE(3))) continue;
    const cost = repairPrice(item.metadata, item.bytes[1]!, item.bytes[7]!, item.bytes[2]!, mode);
    if (cost === null || cost <= 0 || balance - cost < 1) continue;
    const durability = equipmentDurability(item.metadata, (item.bytes[1]! >> 3) & 15, item.bytes[7]! & 63)!;
    balance -= cost;
    next[item.slot * 10 + 2] = durability;
    repairs.push({ slot: item.slot, durability, money: balance });
  }
  return {
    ok: repairs.length > 0,
    reason: repairs.length ? "repaired" : "nothing_repaired",
    Inventory: next.toString("hex"),
    Money: balance,
    repairs,
  };
}
