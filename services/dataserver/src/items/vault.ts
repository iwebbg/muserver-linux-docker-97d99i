import { createHash } from "node:crypto";
import type { ItemCatalog } from "./catalog.ts";
import { storedInventory, storedWarehouse, wireItem, type StoredItem } from "./inventory.ts";
const maxMoney = 2000000000;
/** Gamemain.cpp GetWarehouseUsedHowMuch, unlocked vaults only. */
export function vaultFee(level: number, protectedVault = false) {
  if (!Number.isInteger(level) || level < 1 || level > 400) throw Error("unsupported_level");
  let fee = Math.max(1, Math.trunc(level * level * 0.1 * 0.4) + (protectedVault ? level * 2 : 0));
  if (fee >= 1000) fee = Math.trunc(fee / 100) * 100;
  else if (fee >= 100) fee = Math.trunc(fee / 10) * 10;
  return fee;
}
export function vaultState(row: {
  Items: Buffer | null;
  Money: number | null;
  DbVersion: number;
  pw: number | null;
  MultiVault: number;
  bankEpoch?: string;
}) {
  if (
    row.DbVersion !== 1 ||
    !Number.isInteger(row.MultiVault) ||
    row.MultiVault < 0 ||
    row.MultiVault > 10 ||
    (row.bankEpoch !== undefined &&
      !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(row.bankEpoch)) ||
    !Number.isInteger(row.pw ?? 0) ||
    (row.pw ?? 0) < 0 ||
    (row.pw ?? 0) > 9999
  )
    throw Error("unsupported_vault");
  const bytes = row.Items == null || row.Items.length === 0 ? Buffer.alloc(1200, 255) : row.Items;
  if (!Buffer.isBuffer(bytes) || bytes.length !== 1200) throw Error("invalid_vault_size");
  const money = row.Money ?? 0;
  if (!Number.isInteger(money) || money < 0 || money > maxMoney) throw Error("invalid_vault_money");
  const Items = bytes.toString("hex");
  return {
    Items,
    WarehouseMoney: money,
    Protected: (row.pw ?? 0) !== 0,
    vaultHash: createHash("sha256")
      .update(JSON.stringify([Items, money, row.DbVersion, row.pw, row.MultiVault, row.bankEpoch ?? null]))
      .digest("hex"),
  };
}
export interface VaultMove {
  sourceLocation: number;
  destinationLocation: number;
  source: number;
  destination: number;
  item: string;
}
/** UserInventory.cpp gObjInventoryMoveItem: bag0 <-> warehouse2 or2->2.
 * First slice: empty destinations, gear0..11 and plain potions14/0..8.
 * No equipment slots, quest items, merging, swaps or serial creation. */
export function moveVault(
  inventory: Buffer,
  items: Buffer,
  money: number,
  warehouseMoney: number,
  level: number,
  catalog: ItemCatalog,
  input: VaultMove,
  protectedVault = false,
) {
  if (![money, warehouseMoney].every((n) => Number.isInteger(n) && n >= 0 && n <= maxMoney))
    throw Error("invalid_money");
  const refuse = (reason: string) => ({
    ok: false,
    reason,
    Inventory: inventory.toString("hex"),
    Items: items.toString("hex"),
    Money: money,
    WarehouseMoney: warehouseMoney,
    fee: 0,
  });
  const { sourceLocation: from, destinationLocation: to, source, destination } = input;
  if (
    ![
      [0, 2],
      [2, 0],
      [2, 2],
    ].some(([a, b]) => a === from && b === to) ||
    !Number.isInteger(source) ||
    !Number.isInteger(destination) ||
    source < (from === 0 ? 12 : 0) ||
    source >= (from === 0 ? 76 : 120) ||
    destination < (to === 0 ? 12 : 0) ||
    destination >= (to === 0 ? 76 : 120) ||
    (from === to && source === destination) ||
    !/^[a-f0-9]{8}$/.test(input.item)
  )
    return refuse("invalid_transfer");
  let bag: StoredItem[], vault: StoredItem[];
  try {
    bag = storedInventory(inventory, catalog);
    vault = storedWarehouse(items, catalog);
  } catch {
    return refuse("invalid_container");
  }
  const rows = [...bag, ...vault];
  if (rows.some((row) => row.definition === 389)) return refuse("unresolved_client_footprint");
  const serials = new Set<number>();
  for (const row of rows) {
    if (!row.metadata.serial) continue;
    const serial = row.bytes.readUInt32BE(3);
    if (serial === 0 || serial === 0xffffffff) continue;
    if (serials.has(serial)) return refuse("duplicate_serial");
    serials.add(serial);
  }
  const moving = (from === 0 ? bag : vault).find((row) => row.slot === source);
  if (!moving) return refuse("missing_item");
  if (!wireItem(moving.bytes).equals(Buffer.from(input.item, "hex"))) return refuse("source_changed");
  if (!(
    moving.metadata.group <= 11 ||
    (moving.definition >= 448 &&
      moving.definition <= 456 &&
      moving.bytes[1] === 0 &&
      (moving.bytes[7]! & 127) === 0 &&
      moving.bytes[2]! > 0)
  ))
    return refuse("unsupported_item");
  const first = to === 0 ? 12 : 0,
    height = to === 0 ? 8 : 15,
    x = (destination - first) % 8,
    y = Math.floor((destination - first) / 8);
  if (x + moving.metadata.width > 8 || y + moving.metadata.height > height) return refuse("grid_bounds");
  const occupied = new Set<number>();
  for (const row of to === 0 ? bag : vault) {
    if (row.slot < first || (from === to && row.slot === source)) continue;
    const rx = (row.slot - first) % 8,
      ry = Math.floor((row.slot - first) / 8);
    for (let dy = 0; dy < row.metadata.height; dy++)
      for (let dx = 0; dx < row.metadata.width; dx++) occupied.add((ry + dy) * 8 + rx + dx);
  }
  for (let dy = 0; dy < moving.metadata.height; dy++)
    for (let dx = 0; dx < moving.metadata.width; dx++)
      if (occupied.has((y + dy) * 8 + x + dx)) return refuse("occupied_destination");
  const fee = from === 2 && to === 0 ? vaultFee(level, protectedVault) : 0;
  if (fee > 0 && money - fee <= 0 && warehouseMoney - fee <= 0) return refuse("insufficient_fee");
  const nextInventory = Buffer.from(inventory),
    nextItems = Buffer.from(items);
  (from === 0 ? nextInventory : nextItems).fill(255, source * 10, source * 10 + 10);
  moving.bytes.copy(to === 0 ? nextInventory : nextItems, destination * 10);
  return {
    ok: true,
    reason: "moved",
    Inventory: nextInventory.toString("hex"),
    Items: nextItems.toString("hex"),
    Money: money - (fee > 0 && money - fee > 0 ? fee : 0),
    WarehouseMoney: warehouseMoney - (fee > 0 && money - fee <= 0 ? fee : 0),
    fee,
  };
}

/** ProtocolWarehouse.cpp CGWarehouseMoneyInOut, unlocked base bank only.
 * Withdrawal cap is checked BEFORE fee; failed fee payment undoes the transfer. */
export function transferVaultMoney(
  money: number,
  stored: number,
  level: number,
  mode: number,
  amount: number,
  protectedVault = false,
  limit = 100000000,
) {
  if (![money, stored].every((n) => Number.isInteger(n) && n >= 0 && n <= maxMoney)) throw Error("invalid_money");
  const refuse = (reason: string) => ({ ok: false, reason, Money: money, WarehouseMoney: stored, fee: 0 });
  if ((mode !== 0 && mode !== 1) || !Number.isInteger(amount) || amount <= 0 || amount > limit)
    return refuse("invalid_transfer");
  if (mode === 0) {
    if (amount > money || stored + amount > limit) return refuse("deposit_limit");
    return { ok: true, reason: "deposited", Money: money - amount, WarehouseMoney: stored + amount, fee: 0 };
  }
  if (amount > stored || money + amount > maxMoney) return refuse("withdrawal_limit");
  let carried = money + amount,
    warehouse = stored - amount;
  const fee = vaultFee(level, protectedVault);
  if (carried - fee > 0) carried -= fee;
  else if (warehouse - fee > 0) warehouse -= fee;
  else return refuse("insufficient_fee");
  return { ok: true, reason: "withdrawn", Money: carried, WarehouseMoney: warehouse, fee };
}
