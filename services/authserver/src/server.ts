import { log } from "./logger.ts";
import { createServer } from "node:http";
import { createHash, timingSafeEqual } from "node:crypto";
import type { Sessions, LoginInput, LeaseInput } from "./sessions.ts";
export function createAuthServer(sessions: Sessions, secret: string, ready: () => Promise<unknown>) {
  if (secret.length < 32) throw Error("AUTH_SHARED_SECRET must contain at least 32 characters");
  const expected = createHash("sha256").update(`Bearer ${secret}`).digest();
  let pending = 0;
  const server = createServer(async (request, response) => {
    const started = performance.now();
    const operation =
      request.url === "/health"
        ? "health"
        : ["/login", "/renew", "/release"].includes(request.url ?? "")
          ? request.url!.slice(1)
          : "unknown";
    response.once("finish", () => {
      const status = response.statusCode;
      if (operation === "health" && status < 400) return;
      log(status >= 500 ? "error" : status >= 400 ? "warn" : "debug", "request_completed", {
        operation,
        status,
        durationMs: Math.round(performance.now() - started),
      });
    });
    response.setHeader("Content-Type", "application/json");
    response.setHeader("Cache-Control", "no-store");
    const reply = (status: number, value: unknown) => {
      response.writeHead(status);
      response.end(JSON.stringify(value));
    };
    if (
      !timingSafeEqual(
        expected,
        createHash("sha256")
          .update(request.headers.authorization ?? "")
          .digest(),
      )
    ) {
      request.resume();
      reply(401, { error: "unauthorized" });
      return;
    }
    if (pending >= 64) {
      request.resume();
      reply(503, { error: "busy" });
      return;
    }
    pending++;
    try {
      if (request.method === "GET" && request.url === "/health") {
        await ready();
        reply(200, { status: "ok" });
        return;
      }
      if (request.method !== "POST" || !["/login", "/renew", "/release"].includes(request.url ?? "")) {
        request.resume();
        reply(404, { error: "route" });
        return;
      }
      let body = "";
      for await (const chunk of request) {
        body += chunk.toString("utf8");
        if (Buffer.byteLength(body) > 2048) {
          reply(413, { error: "body limit" });
          request.destroy();
          return;
        }
      }
      let input: unknown;
      try {
        input = JSON.parse(body);
      } catch {
        reply(400, { error: "invalid JSON" });
        return;
      }
      if (!input || typeof input !== "object") {
        reply(400, { error: "invalid request" });
        return;
      }
      if (request.url === "/login") {
        const result = await sessions.login(input as LoginInput);
        log(result.result === 1 ? "info" : "warn", "login_result", { result: result.result });
        reply(200, result);
      } else
        reply(200, {
          ok: await (request.url === "/renew"
            ? sessions.renew(input as LeaseInput)
            : sessions.release(input as LeaseInput)),
        });
    } catch {
      if (!response.headersSent) reply(503, { error: "authentication unavailable" });
      else response.destroy();
    } finally {
      pending--;
    }
  });
  server.requestTimeout = 5000;
  server.headersTimeout = 5000;
  server.keepAliveTimeout = 1000;
  server.maxConnections = 128;
  let cleaning = false,
    job: Promise<unknown> = Promise.resolve();
  const timer = setInterval(() => {
    if (!cleaning) {
      cleaning = true;
      job = sessions
        .expire()
        .catch(() => {
          log("error", "session_expiry_failed");
        })
        .finally(() => {
          cleaning = false;
        });
    }
  }, 1000);
  timer.unref();
  return {
    server,
    async close() {
      clearInterval(timer);
      const closed = server.listening
        ? new Promise<void>((yes, no) => server.close((e) => (e ? no(e) : yes())))
        : Promise.resolve();
      server.closeAllConnections();
      await closed;
      await job;
    },
  };
}
