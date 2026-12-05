export interface MonsterSettings {
  readonly enabled: boolean;
  readonly hpReductionPercent: number;
}
/** MonsterHp is a reduction in source MonsterAttr.cpp, not an HP multiplier. */
export function readMonsterSettings(env: NodeJS.ProcessEnv = {}): MonsterSettings {
  const integer = (name: string, fallback: number, max: number) => {
    const value = env[name] ?? String(fallback);
    if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value)) || Number(value) > max)
      throw Error(`Invalid ${name}`);
    return Number(value);
  };
  return Object.freeze({
    enabled: integer("MU_MONSTERS_ENABLED", 1, 1) === 1,
    hpReductionPercent: integer("MU_MONSTER_HP_REDUCTION_PERCENT", 0, 100),
  });
}
