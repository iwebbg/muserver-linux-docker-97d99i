/** DTData/TradeSystem.ini: the ini order is Lorencia, Dungeon, Devias, Noria, Lost Tower, Exile, Stadium, Atlans, Tarkan, Icarus;
 * message MSG264 + index is shown when trading is off. Icarus is map 10 (map 9 is Devil Square). */
const MAPS = [
  ["LORENCIA", 0],
  ["DUNGEON", 1],
  ["DEVIAS", 2],
  ["NORIA", 3],
  ["LOST_TOWER", 4],
  ["EXILE", 5],
  ["STADIUM", 6],
  ["ATLANS", 7],
  ["TARKAN", 8],
  ["ICARUS", 10],
] as const;
export interface TradeMapSettings {
  /** MSG number for a map where trading is disabled, or undefined when trading is allowed there. */
  readonly refusal: (map: number) => number | undefined;
}
export function readTradeMapSettings(env: NodeJS.ProcessEnv = {}): TradeMapSettings {
  const disabled = new Map<number, number>();
  MAPS.forEach(([name, map], index) => {
    const value = env[`MU_TRADE_IN_${name}`] ?? "1";
    if (value !== "0" && value !== "1") throw Error(`Invalid MU_TRADE_IN_${name}`);
    if (value === "0") disabled.set(map, 264 + index);
  });
  return Object.freeze({ refusal: (map: number) => disabled.get(map) });
}
