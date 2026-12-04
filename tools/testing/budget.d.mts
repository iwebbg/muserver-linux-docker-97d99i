export function requireBudget(): Promise<{ path: string; limits: Record<string, string>; cgroup: string }>;
