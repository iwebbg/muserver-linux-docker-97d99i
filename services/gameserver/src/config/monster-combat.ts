export interface MonsterCombatSettings {
  readonly enabled: boolean;
}
/** Opt-in until player auto-respawn/death penalties are implemented. */
export function readMonsterCombatSettings(env: NodeJS.ProcessEnv = {}): MonsterCombatSettings {
  const value = env.MU_MONSTER_ATTACKS_ENABLED ?? "0";
  if (!/^[01]$/.test(value)) throw Error("Invalid MU_MONSTER_ATTACKS_ENABLED");
  return Object.freeze({ enabled: value === "1" });
}
