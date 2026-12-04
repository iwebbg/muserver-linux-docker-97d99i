type Level = "debug" | "info" | "warn" | "error";
const ranks = { debug: 10, info: 20, warn: 30, error: 40 };
// Deliberate allowlist: never serialize request bodies, Error objects or packets.
const fields = new Set(
  "connection account character operation status result durationMs map x y opcode subcode revision reason port host configuredRealms count batch migrations signal".split(
    " ",
  ),
);
export function createLogger(
  write: (line: string) => unknown = (line) => process.stdout.write(line),
  level = process.env.LOG_LEVEL ?? "info",
) {
  const threshold = ranks[level as Level] ?? ranks.info;
  return (severity: Level, event: string, context: Record<string, unknown> = {}) => {
    if (ranks[severity] < threshold) return;
    const safe: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(context)) {
      if (!fields.has(key)) continue;
      if (typeof value === "string") safe[key] = value.slice(0, 128);
      else if (typeof value === "number" && Number.isFinite(value)) safe[key] = value;
      else if (key === "migrations" && Array.isArray(value))
        safe[key] = value.filter((v) => typeof v === "string").slice(0, 64);
    }
    write(
      JSON.stringify({
        timestamp: new Date().toISOString(),
        level: severity,
        service: "connect-server",
        event,
        ...safe,
      }) + "\n",
    );
  };
}
export const log = createLogger();
