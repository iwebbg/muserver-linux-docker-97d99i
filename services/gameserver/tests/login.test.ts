import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { nativePostgres } from "../../../tools/testing/native-postgres.mjs";
import { createDatabase } from "../../dataserver/src/database/client.ts";
import { migrateDatabase } from "../../dataserver/src/database/migrations.ts";
import { Sessions } from "../../authserver/src/sessions.ts";
import { createAuthServer } from "../../authserver/src/server.ts";
import { createGameServer } from "../src/server.ts";
import { readGameProfile, GameFramer, decrypt } from "../src/protocol.ts";
import { createConnectServer } from "../../connectserver/src/server.ts";
import { test } from "node:test";
import { createServer as createHttpServer } from "node:http";
import assert from "node:assert/strict";
import { once } from "node:events";
import { connect, type Socket, type Server } from "node:net";
import { pathToFileURL } from "node:url";
const clientRoot = "/home/zdev/Documents/GitHub/iwebbg/muonline-client-97d-99i";
const source = (path: string) => import(pathToFileURL(clientRoot + path).href);
async function listen(server: Server) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const at = server.address();
  assert.ok(at && typeof at !== "string");
  return at.port;
}
async function reader(port: number) {
  const socket = connect(port, "127.0.0.1"),
    framer = new GameFramer(),
    queued: Buffer[] = [],
    waiting: ((packet: Buffer) => void)[] = [];
  socket.on("error", () => {});
  socket.on("data", (data) => {
    for (const packet of framer.push(data)) {
      const yes = waiting.shift();
      if (yes) yes(packet);
      else queued.push(packet);
    }
  });
  return {
    socket,
    next: () => (queued.length ? Promise.resolve(queued.shift()!) : new Promise<Buffer>((yes) => waiting.push(yes))),
  };
}
async function offline(check: () => Promise<boolean>, timeoutMs = 4000) {
  const deadline = Date.now() + timeoutMs;
  while (!(await check())) {
    if (Date.now() > deadline) throw Error("Disconnect cleanup timeout");
    await new Promise((yes) => setTimeout(yes, 20));
  }
}
test(
  "real web-client protocol crosses TCP GameServer, HTTP AuthServer and PostgreSQL",
  { timeout: 30000 },
  async () => {
    const pg = await nativePostgres(),
      database = createDatabase(pg.connection, 4),
      secret = "isolated-game-login-secret-never-used-outside-tests";
    const sockets: Socket[] = [];
    let auth: ReturnType<typeof createAuthServer> | undefined,
      game: ReturnType<typeof createGameServer> | undefined,
      cs: ReturnType<typeof createConnectServer> | undefined;
    try {
      await migrateDatabase(database);
      await database("MEMB_INFO").insert({
        memb___id: "Audio",
        memb__pwd: "TestPass",
        memb_name: "Test",
        sno__numb: "0000000000000",
        bloc_code: "0",
        ctl1_code: "0",
      });
      auth = createAuthServer(new Sessions(database, secret, 1500), secret, () => database.raw("SELECT 1"));
      const authPort = await listen(auth.server);
      const profile = await readGameProfile("/home/zdev/Downloads/muserver 97d+99i/Data");
      const { readBundledLoginProfile } = await source("/apps/desktop/bundled-login-profile.ts");
      const clientProfile = await readBundledLoginProfile(clientRoot);
      assert.deepEqual(
        profile.version,
        Buffer.from(clientProfile.version),
        "reference server and actual client version differ",
      );
      assert.deepEqual(
        profile.serial,
        Buffer.from(clientProfile.serial),
        "reference server and actual client serial differ",
      );
      const client = await source("/packages/protocol/src/game-login.ts");
      const modulus = await source("/packages/protocol/src/modulus.ts");
      const enc = { modulus: [65537, 65537, 65537, 65537], factor: [3, 3, 3, 3], xor: [11, 22, 33, 44] };
      const dec = { ...enc, factor: [21846, 21846, 21846, 21846] };
      assert.deepEqual(
        decrypt(Buffer.from("b50329c44035303108cdf8", "hex"), dec),
        Buffer.from([0, 1, 2, 3, 4, 5, 6, 7]),
      );
      for (const size of [1, 7, 8, 9, 48, 100]) {
        const bytes = Buffer.alloc(size, 0x71);
        assert.deepEqual(decrypt(Buffer.from(modulus.encryptModulus(bytes, enc)), dec), bytes);
      }
      game = createGameServer(profile, `http://127.0.0.1:${authPort}`, secret);
      const port = await listen(game.server);
      // Use the actual client's discovery session and raw server code (zero).
      cs = createConnectServer([{ code: 0, host: "127.0.0.1", port, load: 0, online: true }]);
      const csPort = await listen(cs.server);
      const connectModule = await source("/packages/protocol/src/connect-server.ts");
      const peer = await reader(csPort);
      sockets.push(peer.socket);
      // ConnectServer's C2 list has a separate length header; read that response directly.
      const hello = await peer.next();
      const selection = new connectModule.ConnectServerSession();
      // Attach a C2-aware one-response reader before sending the list request.
      peer.socket.removeAllListeners("data");
      const response = (expected: number) =>
        new Promise<Buffer>((yes, no) => {
          let buf = Buffer.alloc(0);
          const onData = (part: Buffer) => {
            buf = Buffer.concat([buf, part]);
            if (buf.length >= expected) {
              peer.socket.off("data", onData);
              yes(buf);
            }
          };
          peer.socket.on("data", onData);
          peer.socket.once("error", no);
        });
      const list = response(10);
      peer.socket.write(selection.receive(hello));
      selection.receive(await list);
      const endpoint = response(22);
      peer.socket.write(selection.select(0));
      selection.receive(await endpoint);
      assert.equal(selection.redirect.port, port);
      peer.socket.destroy();
      const good = await reader(port);
      sockets.push(good.socket);
      client.decodeGameGreeting(await good.next(), clientProfile.version);
      const request = Buffer.from(client.loginRequest("aUdIo", "TestPass", 1, 0, clientProfile));
      good.socket.write(request.subarray(0, 7));
      good.socket.write(request.subarray(7));
      assert.equal(client.decodeLoginResult(await good.next()), 1);
      assert.equal((await database("MEMB_STAT").where("memb___id", "Audio").first())!.ConnectStat, 1);
      const initialExpiry = (await database
        .withSchema("mu_runtime")
        .table("session_leases")
        .first())!.expires_at.getTime();
      await offline(
        async () =>
          (await database.withSchema("mu_runtime").table("session_leases").first())!.expires_at.getTime() >
          initialExpiry,
      );
      const duplicate = await reader(port);
      sockets.push(duplicate.socket);
      await duplicate.next();
      duplicate.socket.write(client.loginRequest("AUDIO", "TestPass", 2, 0, clientProfile));
      assert.equal(client.decodeLoginResult(await duplicate.next()), 3);
      duplicate.socket.destroy();
      const closed = once(good.socket, "close");
      good.socket.destroy();
      await closed;
      await offline(async () => (await database("MEMB_STAT").first())!.ConnectStat === 0);
      const wrong = await reader(port);
      sockets.push(wrong.socket);
      await wrong.next();
      wrong.socket.write(
        Buffer.concat([
          Buffer.from(client.loginRequest("Audio", "bad", 3, 0, clientProfile)),
          Buffer.from(client.loginRequest("Audio", "TestPass", 4, 1, clientProfile)),
        ]),
      );
      assert.equal(client.decodeLoginResult(await wrong.next()), 0);
      assert.equal(client.decodeLoginResult(await wrong.next()), 1);
      wrong.socket.destroy();
      await offline(async () => (await database("MEMB_STAT").first())!.ConnectStat === 0);
      const mismatch = await reader(port);
      sockets.push(mismatch.socket);
      await mismatch.next();
      mismatch.socket.write(
        Buffer.concat([
          Buffer.from(
            client.loginRequest("Audio", "TestPass", 5, 0, { ...clientProfile, version: new Uint8Array(5).fill(48) }),
          ),
          Buffer.from(client.loginRequest("Audio", "TestPass", 6, 1, clientProfile)),
        ]),
      );
      assert.equal(client.decodeLoginResult(await mismatch.next()), 6);
      mismatch.socket.destroy();
      // Disconnect after the DB claim but before the login response reaches GameServer.
      let releaseReply!: () => void, claimed!: () => void;
      const held = new Promise<void>((yes) => {
          releaseReply = yes;
        }),
        claimSeen = new Promise<void>((yes) => {
          claimed = yes;
        });
      const proxy = createHttpServer(async (request, response) => {
        let body = "";
        for await (const chunk of request) body += chunk.toString();
        try {
          const upstream = await fetch(`http://127.0.0.1:${authPort}${request.url}`, {
            method: "POST",
            headers: { authorization: `Bearer ${secret}`, "content-type": "application/json" },
            body,
          });
          const result = await upstream.text();
          if (request.url === "/login") {
            claimed();
            await held;
          }
          response.writeHead(upstream.status, { "content-type": "application/json" });
          response.end(result);
        } catch {
          response.writeHead(503).end();
        }
      });
      const proxyPort = await listen(proxy),
        delayed = createGameServer(profile, `http://127.0.0.1:${proxyPort}`, secret);
      try {
        const delayedPort = await listen(delayed.server),
          departing = await reader(delayedPort);
        sockets.push(departing.socket);
        await departing.next();
        departing.socket.write(client.loginRequest("Audio", "TestPass", 7, 0, clientProfile));
        await claimSeen;
        assert.equal((await database("MEMB_STAT").first())!.ConnectStat, 1);
        const closeSeen = once(departing.socket, "close");
        departing.socket.destroy();
        await closeSeen;
        releaseReply();
        await offline(async () => (await database("MEMB_STAT").first())!.ConnectStat === 0, 1000);
      } finally {
        releaseReply();
        await delayed.close();
        proxy.closeAllConnections();
        await new Promise<void>((yes) => proxy.close(() => yes()));
      }
      const malformed = await reader(port);
      sockets.push(malformed.socket);
      await malformed.next();
      const dropped = once(malformed.socket, "close"),
        corrupt = Buffer.from(request);
      corrupt[12]! ^= 1;
      malformed.socket.write(corrupt);
      await dropped;
      assert.equal((await database("MEMB_STAT").first())!.ConnectStat, 0);
    } finally {
      for (const socket of sockets) socket.destroy();
      await cs?.close();
      await game?.close();
      await auth?.close();
      await database.destroy();
      await pg.close();
    }
  },
);
