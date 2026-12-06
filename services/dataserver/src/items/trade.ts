import { pickupGroundItem } from "./ground.ts";
import type { ItemCatalog } from "./catalog.ts";
export interface TradeSide {
  readonly Inventory: Buffer;
  readonly Money: number;
  /** Offered bag items in offer-cell order: the slot they occupy and their 10 stored bytes. */
  readonly offers: readonly { slot: number; item: Buffer }[];
  readonly offeredMoney: number;
}
export const tradeMoneyCap = 2000000000;
function removed(side: TradeSide) {
  const next = Buffer.from(side.Inventory),
    seen = new Set<number>();
  if (side.offers.length > 32) throw Error("too_many_offers");
  for (const offer of side.offers) {
    if (
      !Number.isInteger(offer.slot) ||
      offer.slot < 12 ||
      offer.slot > 75 ||
      seen.has(offer.slot) ||
      offer.item.length !== 10
    )
      throw Error("invalid_offer");
    seen.add(offer.slot);
    if (!next.subarray(offer.slot * 10, offer.slot * 10 + 10).equals(offer.item)) throw Error("offer_changed");
    next.fill(255, offer.slot * 10, offer.slot * 10 + 10);
  }
  if (
    !Number.isInteger(side.offeredMoney) ||
    side.offeredMoney < 0 ||
    side.offeredMoney > 100000000 ||
    side.offeredMoney > side.Money
  )
    throw Error("invalid_money");
  return next;
}
/** UserTrade gObjTradeOkButton: both sides give their offers and receive the partner's in first-fit bag
 * slots. The source silently capped zen at the maximum (destroying the surplus); here the trade is refused
 * instead (docs/SOURCE_BUG_FIXES.md). Pure: persistence stays with the caller. */
export function tradeInventories(a: TradeSide, b: TradeSide, catalog: ItemCatalog) {
  let aOut: Buffer, bOut: Buffer;
  try {
    aOut = removed(a);
    bOut = removed(b);
  } catch (error) {
    return { ok: false as const, reason: (error as Error).message };
  }
  const moneyA = a.Money - a.offeredMoney + b.offeredMoney,
    moneyB = b.Money - b.offeredMoney + a.offeredMoney;
  if (moneyA > tradeMoneyCap || moneyB > tradeMoneyCap) return { ok: false as const, reason: "money_cap" };
  let aFinal = aOut,
    bFinal = bOut;
  try {
    for (const offer of b.offers) aFinal = Buffer.from(pickupGroundItem(aFinal, catalog, offer.item).Inventory, "hex");
    for (const offer of a.offers) bFinal = Buffer.from(pickupGroundItem(bFinal, catalog, offer.item).Inventory, "hex");
  } catch (error) {
    const reason = (error as Error).message;
    return { ok: false as const, reason: reason === "inventory_full" ? "no_room" : reason };
  }
  return { ok: true as const, aOut, bOut, aFinal, bFinal, moneyA, moneyB };
}
