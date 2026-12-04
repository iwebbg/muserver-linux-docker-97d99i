import { nativePostgres } from "../../../tools/testing/native-postgres.mjs";
import { createDatabase } from "../../dataserver/src/database/client.ts";
import { migrateDatabase } from "../../dataserver/src/database/migrations.ts";
import { Characters } from "../../dataserver/src/characters.ts";
import { createDataServer } from "../../dataserver/src/server.ts";
import { Sessions } from "../../authserver/src/sessions.ts";
import { createAuthServer } from "../../authserver/src/server.ts";
import { createConnectServer } from "../../connectserver/src/server.ts";
import { createGameServer } from "../src/server.ts";
import { readGameProfile } from "../src/protocol.ts";
import { World } from "../src/world.ts";
import { once } from "node:events";
import type { Server } from "node:net";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
export const clientRoot = "/home/zdev/Documents/GitHub/iwebbg/muonline-client-97d-99i";
export const source = (path: string) => import(pathToFileURL(clientRoot + path).href);
export async function listen(server: Server) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const at = server.address();
  assert.ok(at && typeof at !== "string");
  return at.port;
}
export async function until(check: () => boolean | Promise<boolean>, message: string, ms = 8000) {
  const deadline = Date.now() + ms;
  while (!(await check())) {
    if (Date.now() > deadline) throw Error(message);
    await new Promise((yes) => setTimeout(yes, 20));
  }
}
export async function worldFixture() {
  const pg = await nativePostgres(),
    db = createDatabase(pg.connection, 4),
    secret = "isolated-world-test-secret-not-for-deployment";
  let auth: ReturnType<typeof createAuthServer> | undefined,
    data: ReturnType<typeof createDataServer> | undefined,
    game: ReturnType<typeof createGameServer> | undefined,
    cs: ReturnType<typeof createConnectServer> | undefined;
  const close = async () => {
    await cs?.close();
    await game?.close();
    await data?.close();
    await auth?.close();
    await db.destroy();
    await pg.close();
  };
  try {
    await migrateDatabase(db);
    await db("MEMB_INFO").insert(
      ["Audio", "Other"].map((memb___id) => ({
        memb___id,
        memb__pwd: "TestPass",
        memb_name: "Test",
        sno__numb: "0000000000000",
        bloc_code: "0",
        ctl1_code: "0",
      })),
    );
    auth = createAuthServer(new Sessions(db, secret, 30000), secret, () => db.raw("SELECT 1"));
    data = createDataServer(new Characters(db), secret, () => db.raw("SELECT 1"));
    const authPort = await listen(auth.server),
      dataPort = await listen(data.server),
      world = await World.load("/home/zdev/Downloads/muserver 97d+99i/Data");
    game = createGameServer(
      await readGameProfile("/home/zdev/Downloads/muserver 97d+99i/Data"),
      `http://127.0.0.1:${authPort}`,
      secret,
      "AudioTest",
      { url: `http://127.0.0.1:${dataPort}`, world },
    );
    const gamePort = await listen(game.server);
    cs = createConnectServer([{ code: 0, host: "127.0.0.1", port: gamePort, load: 0, online: true }]);
    return { db, world, secret, csPort: await listen(cs.server), close };
  } catch (error) {
    await close();
    throw error;
  }
}
