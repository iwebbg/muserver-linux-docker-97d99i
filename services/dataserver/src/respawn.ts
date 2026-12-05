import { unsignedExperience } from "./experience.ts";
export const respawnFields = [
  "Life",
  "MaxLife",
  "Mana",
  "MaxMana",
  "MapNumber",
  "MapPosX",
  "MapPosY",
  "MapDir",
  "Experience",
  "Money",
] as const;
export interface RespawnRequest {
  sourceMap: number;
  map: number;
  x: number;
  y: number;
  direction: number;
  positionRevision: number;
  inventoryHash: string;
}
export function respawnMap(map: number) {
  return Number.isInteger(map) && map >= 0 && map <= 10 && map !== 9
    ? map === 0 || map === 1
      ? 0
      : map === 10
        ? 2
        : map
    : null;
}
export function respawnState(hero: Record<string, any>): Record<(typeof respawnFields)[number], number> {
  return {
    ...Object.fromEntries(respawnFields.map((f) => [f, hero[f]])),
    Experience: unsignedExperience(hero.Experience),
  } as Record<(typeof respawnFields)[number], number>;
}
