import { learnableScrolls } from "../skills/learning.ts";
import { equipmentDurability, equipmentPrice, nativeWeaponSkill } from "./equipment-price.ts";
import type { ItemCatalog, ItemDefinition } from "./catalog.ts";
import { storedInventory } from "./inventory.ts";
export const MAX_ZEN = 2000000000;
const round = (gold: number) =>
  gold >= 1000 ? Math.trunc(gold / 100) * 100 : gold >= 100 ? Math.trunc(gold / 10) * 10 : gold;
/** zzzitem.cpp CItem::Value: quantity-bearing14/0..8, plain items only. */
export function potionPrice(metadata: Readonly<ItemDefinition>, flags: number, options: number, quantity: number) {
  if (
    metadata.group !== 14 ||
    metadata.index > 8 ||
    metadata.width !== 1 ||
    metadata.height !== 1 ||
    metadata.serial ||
    metadata.value < 1 ||
    !Number.isInteger(metadata.value) ||
    metadata.value > 255 ||
    flags !== 0 ||
    (options & 127) !== 0 ||
    !Number.isInteger(quantity) ||
    quantity < 1 ||
    quantity > 255
  )
    return null;
  const gold = Math.trunc((metadata.value * metadata.value * 10) / 12) * quantity;
  return { buy: round(gold), sell: round(Math.trunc(gold / 3)) };
}
/** zzzitem.cpp CItem::Value: plain level0 arrows/bolts. Quantity sets the
 * initial value, then source sale wear applies against base durability255. */
export function ammoPrice(metadata: Readonly<ItemDefinition>, flags: number, options: number, quantity: number) {
  if (
    ![135, 143].includes(metadata.id) ||
    metadata.group !== 4 ||
    metadata.width !== 1 ||
    metadata.height !== 1 ||
    metadata.serial ||
    metadata.price !== 0 ||
    metadata.durability !== 255 ||
    flags !== 0 ||
    options !== 0 ||
    !Number.isInteger(quantity) ||
    quantity < 1 ||
    quantity > 255
  )
    return null;
  const gold = Math.trunc(Math.fround(Math.fround((metadata.id === 143 ? 70 : 100) * quantity) / metadata.durability));
  let sell = Math.trunc(gold / 3);
  const wear = Math.fround(1 - Math.fround(quantity / metadata.durability));
  sell -= Math.trunc(sell * 0.6 * wear);
  return { buy: round(gold), sell: round(sell) };
}
/** CItem::Value returns from the positive BuyMoney branch before durability
 * wear. Plain supported scrolls have zero base durability and are whole items,
 * never potion stacks. A missing fixed price is outside this reviewed slice. */
export function scrollPrice(metadata: Readonly<ItemDefinition>, flags: number, options: number, durability: number) {
  if (
    !learnableScrolls.has(metadata.id) ||
    metadata.group !== 15 ||
    !metadata.serial ||
    metadata.width !== 1 ||
    metadata.height !== 2 ||
    flags !== 0 ||
    options !== 128 ||
    !Number.isInteger(durability) ||
    durability < 0 ||
    durability > 255 ||
    !Number.isInteger(metadata.price) ||
    metadata.price < 1 ||
    metadata.price > 2147483647
  )
    return null;
  return { buy: round(metadata.price), sell: round(Math.trunc(metadata.price / 3)) };
}
export interface Stock {
  slot: number;
  bytes: Buffer;
  buy: number;
}
/** Shop.cpp CShop::InsertItem:8x15 row-major anchors, including unsupported rows.
 * Verified plain potions/ammo/active scrolls and ordinary equipment are offered. */
export function shopStock(catalog: ItemCatalog, shop: number): Stock[] {
  const occupied = new Set<number>(),
    result: Stock[] = [];
  for (const item of catalog.shops.get(shop) ?? []) {
    const metadata = catalog.definitions.get(item.definition)!;
    if (item.definition === 389) throw Error("unresolved_client_footprint");
    let slot = -1;
    for (let at = 0; at < 120; at++) {
      const x = at % 8,
        y = Math.floor(at / 8);
      if (x + metadata.width > 8 || y + metadata.height > 15) continue;
      const cells = Array.from(
        { length: metadata.width * metadata.height },
        (_, i) => at + Math.floor(i / metadata.width) * 8 + (i % metadata.width),
      );
      if (cells.some((cell) => occupied.has(cell))) continue;
      cells.forEach((cell) => occupied.add(cell));
      slot = at;
      break;
    }
    if (slot < 0) throw Error("shop_grid_full");
    const flags =
        (item.skill && nativeWeaponSkill(metadata) !== null ? 128 : 0) +
        item.level * 8 +
        item.luck * 4 +
        (item.option & 3),
      options = (item.definition >= 256 ? 128 : 0) | (item.option & 4 ? 64 : 0) | item.excellent,
      quantity = item.durability || equipmentDurability(metadata, item.level, item.excellent) || metadata.durability,
      price =
        potionPrice(metadata, flags, options, quantity) ??
        ammoPrice(metadata, flags, options, quantity) ??
        scrollPrice(metadata, flags, options, quantity) ??
        equipmentPrice(metadata, flags, options, quantity);
    // Base Shop.cpp has no excellent column. Require explicit durability for
    // customized excellent stock until the upgraded loader's default is verified.
    if (!price || (item.excellent !== 0 && item.durability === 0)) continue;
    const bytes = Buffer.alloc(10);
    bytes[0] = item.definition & 255;
    bytes[1] = flags;
    bytes[2] = quantity;
    bytes[7] = options;
    result.push({ slot, bytes, buy: price.buy });
  }
  return result;
}
export function commerce(
  bytes: Buffer,
  money: number,
  catalog: ItemCatalog,
  shop: number,
  kind: "buy" | "sell",
  slot: number,
) {
  const refuse = (reason: string) => ({
    ok: false,
    reason,
    Inventory: bytes.toString("hex"),
    Money: money,
    slot: 255,
    quantityUpdate: null,
  });
  if (!Number.isSafeInteger(money) || money < 0 || money > MAX_ZEN) throw Error("invalid_money");
  if (![0, 2, 5, 9].includes(shop)) return refuse("unsupported_shop");
  let items;
  try {
    items = storedInventory(bytes, catalog);
  } catch {
    return refuse("invalid_inventory");
  }
  if (items.some((item) => item.definition === 389)) return refuse("unresolved_client_footprint");
  const next = Buffer.from(bytes);
  if (kind === "sell") {
    const item = items.find((item) => item.slot === slot && slot >= 12);
    if (!item) return refuse("missing_item");
    const price =
      potionPrice(item.metadata, item.bytes[1]!, item.bytes[7]!, item.bytes[2]!) ??
      ammoPrice(item.metadata, item.bytes[1]!, item.bytes[7]!, item.bytes[2]!) ??
      scrollPrice(item.metadata, item.bytes[1]!, item.bytes[7]!, item.bytes[2]!) ??
      equipmentPrice(item.metadata, item.bytes[1]!, item.bytes[7]!, item.bytes[2]!);
    if (item.metadata.serial && [0, 0xffffffff].includes(item.bytes.readUInt32BE(3))) return refuse("invalid_serial");
    if (!price) return refuse("unsupported_price");
    next.fill(255, slot * 10, slot * 10 + 10);
    return {
      ok: true,
      reason: "sold",
      Inventory: next.toString("hex"),
      Money: Math.min(MAX_ZEN, money + price.sell),
      slot,
      quantityUpdate: null,
    };
  }
  const stock = shopStock(catalog, shop).find((item) => item.slot === slot);
  if (!stock) return refuse("unsupported_stock");
  if (money < stock.buy) return refuse("insufficient_money");
  // UserInventory.cpp gObjSearchItem: first bag origin where the WHOLE
  // purchase fits <=3. Do not split purchases or normalize custom20-unit stock.
  const definition = stock.bytes[0]! | ((stock.bytes[7]! & 128) << 1);
  const metadata = catalog.definitions.get(definition)!;
  const target =
    metadata.group === 14
      ? items.find(
          (item) =>
            item.slot >= 12 &&
            item.definition === definition &&
            potionPrice(item.metadata, item.bytes[1]!, item.bytes[7]!, item.bytes[2]!) !== null &&
            item.bytes[2]! + stock.bytes[2]! <= 3,
        )
      : undefined;
  if (target) {
    const quantity = target.bytes[2]! + stock.bytes[2]!;
    next[target.slot * 10 + 2] = quantity;
    return {
      ok: true,
      reason: "merged",
      Inventory: next.toString("hex"),
      Money: money - stock.buy,
      slot: 255,
      quantityUpdate: { slot: target.slot, quantity },
    };
  }
  const occupied = new Set<number>();
  for (const item of items.filter((item) => item.slot >= 12))
    for (let y = 0; y < item.metadata.height; y++)
      for (let x = 0; x < item.metadata.width; x++) occupied.add(item.slot + y * 8 + x);
  let destination = -1;
  for (let at = 12; at < 76; at++) {
    const x = (at - 12) % 8,
      y = Math.floor((at - 12) / 8);
    if (x + metadata.width > 8 || y + metadata.height > 8) continue;
    const cells = Array.from(
      { length: metadata.width * metadata.height },
      (_, i) => at + Math.floor(i / metadata.width) * 8 + (i % metadata.width),
    );
    if (!cells.some((cell) => occupied.has(cell))) {
      destination = at;
      break;
    }
  }
  if (destination < 0) return refuse("inventory_full");
  stock.bytes.copy(next, destination * 10);
  return {
    ok: true,
    reason: "bought",
    Inventory: next.toString("hex"),
    Money: money - stock.buy,
    slot: destination,
    quantityUpdate: null,
  };
}
