import type { DropListSettings } from "../monster-drop-lists.ts";
export interface MonsterDropSettings extends DropListSettings {
  readonly enabled: boolean;
}
/** Material switches govern ordinary list eligibility, not event admission. */
export function readMonsterDropSettings(env: NodeJS.ProcessEnv = {}): MonsterDropSettings {
  const integer = (name: string, fallback: number, min: number, max: number) => {
    const value = env[name] ?? String(fallback);
    if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value)) || Number(value) < min || Number(value) > max)
      throw Error(`Invalid ${name}`);
    return Number(value);
  };
  return Object.freeze({
    enabled: integer("MU_MONSTER_DROPS_ENABLED", 1, 0, 1) === 1,
    devilSquareEnabled: integer("MU_DEVIL_SQUARE_COMMON_MATERIALS_ENABLED", 1, 0, 1) === 1,
    eyesRate: integer("MU_DEVIL_SQUARE_EYE_DROP_RATE", 3, 1, 2147483647),
    keyRate: integer("MU_DEVIL_SQUARE_KEY_DROP_RATE", 3, 1, 2147483647),
  });
}
