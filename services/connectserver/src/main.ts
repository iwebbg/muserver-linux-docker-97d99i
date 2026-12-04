import { readFile } from "node:fs/promises";
import { parseRealms } from "./protocol/connect.ts";
import { createConnectServer } from "./server.ts";
const port = Number(process.env.CONNECT_PORT ?? 44405),
  host = process.env.CONNECT_BIND ?? "0.0.0.0";
if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error("Invalid CONNECT_PORT");
const realms = parseRealms(
  JSON.parse(await readFile(process.env.REALMS_FILE ?? new URL("../config/realms.json", import.meta.url), "utf8")),
);
const app = createConnectServer(realms);
app.server.on("error", (error) => {
  console.error(error.message);
  process.exitCode = 1;
});
app.server.listen(port, host, () =>
  console.log(JSON.stringify({ service: "connect-server", host, port, configuredRealms: realms.length })),
);
for (const signal of ["SIGINT", "SIGTERM"] as const)
  process.once(signal, () => {
    void app.close();
  });
