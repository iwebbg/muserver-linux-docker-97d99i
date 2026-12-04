import { createServer, type Socket } from "node:net";
import { randomUUID } from "node:crypto";
import { GameFramer, decodePacket, loginFields, greeting, loginResult, type GameProfile } from "./protocol.ts";
export interface AuthReply {
  result: number;
  account?: string;
  token?: string;
  ttlMs?: number;
}
export function createGameServer(profile: GameProfile, authUrl: string, secret: string, serverName = "MU97d") {
  if (secret.length < 32 || !/^http:\/\//.test(authUrl)) throw Error("Invalid internal AuthServer configuration");
  const owner = randomUUID();
  const clients = new Map<Socket, { tail: Promise<void>; release: () => Promise<void> }>();
  const slots = new Set<number>();
  let closing = false;
  const api = async (path: string, input: unknown) => {
    const response = await fetch(new URL(path, authUrl), {
      method: "POST",
      headers: { authorization: `Bearer ${secret}`, "content-type": "application/json" },
      body: JSON.stringify(input),
      signal: AbortSignal.timeout(2500),
    });
    if (!response.ok) throw Error("Authentication unavailable");
    return response.json();
  };
  const server = createServer((socket) => {
    if (closing || clients.size >= 256) {
      socket.destroy();
      return;
    }
    let id = 4800;
    while (slots.has(id)) id++;
    slots.add(id);
    const connection = randomUUID(),
      framer = new GameFramer();
    let sequence = 0,
      attempts = 0,
      pending = 0,
      closed = false,
      accepting = true,
      lease: { account: string; owner: string; connection: string; token: string } | null = null,
      renewing = false;
    let heartbeat: ReturnType<typeof setInterval> | undefined;
    const release = async () => {
      const old = lease;
      lease = null;
      if (old)
        try {
          await api("/release", old);
        } catch {
          /* AuthServer TTL owns crash/unavailable cleanup. */
        }
    };
    const state = { tail: Promise.resolve(), release };
    clients.set(socket, state);
    const deadline = setTimeout(() => socket.destroy(), 15000);
    deadline.unref();
    socket.setNoDelay(true);
    socket.setTimeout(30000, () => socket.destroy());
    socket.on("error", () => socket.destroy());
    socket.once("close", () => {
      closed = true;
      accepting = false;
      clearTimeout(deadline);
      clearInterval(heartbeat);
      slots.delete(id);
      void release();
      // Keep in-flight login reachable by shutdown until its compensation completes.
      void state.tail.finally(() => clients.delete(socket));
    });
    socket.write(greeting(id, profile));
    const receive = async (wire: Buffer) => {
      let plain: Buffer | undefined;
      try {
        if (closed || closing || !accepting) return;
        const decoded = decodePacket(wire, profile, sequence);
        plain = decoded.plain;
        if (decoded.sequence !== null) sequence = (sequence + 1) & 255;
        // Character-list/selection belongs to M4: never invent an empty roster.
        if (lease) throw Error("Post-login protocol not implemented");
        if (wire[0] !== 0xc3 || ++attempts > 3) throw Error("Login state/encryption mismatch");
        const fields = loginFields(plain);
        if (!fields.version.equals(profile.version) || !fields.serial.equals(profile.serial)) {
          accepting = false;
          socket.end(loginResult(6));
          return;
        }
        let result: AuthReply;
        try {
          result = await api("/login", {
            account: fields.account,
            password: fields.password,
            owner,
            connection,
            ip: (socket.remoteAddress ?? "").replace(/^::ffff:/, ""),
            server: serverName,
          });
        } catch {
          accepting = false;
          if (!closed) socket.end(loginResult(14));
          return;
        }
        if (![0, 1, 2, 3, 5, 14].includes(result.result)) throw Error("Invalid AuthServer result");
        if (result.result === 1) {
          if (
            typeof result.account !== "string" ||
            typeof result.token !== "string" ||
            !Number.isInteger(result.ttlMs) ||
            result.ttlMs! < 500 ||
            result.ttlMs! > 300000
          )
            throw Error("Invalid AuthServer response");
          lease = { account: result.account, owner, connection, token: result.token };
          if (closed || closing) {
            await release();
            return;
          }
          clearTimeout(deadline);
          heartbeat = setInterval(
            () => {
              if (!lease || renewing) return;
              renewing = true;
              void api("/renew", lease)
                .then((r) => {
                  if (r.ok !== true) socket.destroy();
                })
                .catch(() => socket.destroy())
                .finally(() => {
                  renewing = false;
                });
            },
            Math.max(100, Math.floor(result.ttlMs! / 3)),
          );
          heartbeat.unref();
        }
        if (!closed) socket.write(loginResult(result.result));
      } finally {
        plain?.fill(0);
        wire.fill(0);
        pending--;
      }
    };
    socket.on("data", (chunk) => {
      try {
        for (const wire of framer.push(chunk)) {
          if (++pending > 16) throw Error("Game request queue limit");
          state.tail = state.tail
            .then(() => receive(wire))
            .catch(() => {
              accepting = false;
              socket.destroy();
            });
        }
      } catch {
        accepting = false;
        socket.destroy();
      }
    });
  });
  return {
    server,
    async close() {
      closing = true;
      const entries = [...clients.entries()];
      for (const [socket] of entries) socket.destroy();
      await Promise.all(
        entries.map(async ([, state]) => {
          await state.tail;
          await state.release();
        }),
      );
      if (server.listening) await new Promise<void>((yes, no) => server.close((e) => (e ? no(e) : yes())));
    },
  };
}
