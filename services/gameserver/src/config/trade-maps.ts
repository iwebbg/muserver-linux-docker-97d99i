/** DTData/TradeSystem.ini names ten maps in this order and shows MSG264 + index when trading there is off
 * (the switch itself is MU_TRADE_DISABLED_MAPS). Icarus is map 10; map 9 (Devil Square) has no message. */
const TRADE_MAPS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 10] as const;
export function tradeDisabledMessage(map: number): number | undefined {
  const index = TRADE_MAPS.indexOf(map as (typeof TRADE_MAPS)[number]);
  return index < 0 ? undefined : 264 + index;
}
