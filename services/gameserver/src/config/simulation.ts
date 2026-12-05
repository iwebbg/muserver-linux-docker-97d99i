export interface SimulationSettings {
  readonly enabled: boolean;
  readonly workers: number;
  readonly queueLimit: number;
  readonly decisionsPerTick: number;
}
export function readSimulationSettings(env: NodeJS.ProcessEnv = {}): SimulationSettings {
  const integer = (name: string, fallback: number, min: number, max: number) => {
    const value = env[name] ?? String(fallback);
    if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value)) || Number(value) < min || Number(value) > max)
      throw Error(`Invalid ${name}`);
    return Number(value);
  };
  return Object.freeze({
    enabled: integer("MU_MONSTER_AI_ENABLED", 1, 0, 1) === 1,
    workers: integer("MU_SIMULATION_WORKERS", 2, 1, 4),
    queueLimit: integer("MU_SIMULATION_QUEUE_LIMIT", 128, 1, 1024),
    decisionsPerTick: integer("MU_MONSTER_AI_DECISIONS_PER_TICK", 64, 1, 1024),
  });
}
