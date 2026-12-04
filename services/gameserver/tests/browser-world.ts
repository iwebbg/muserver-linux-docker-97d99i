import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { worldFixture, source, clientRoot, listen, until } from "./world-fixture.ts";
import { createServer, request as proxyRequest } from "node:http";
import { connect } from "node:net";
import { readFile, writeFile, mkdir, stat } from "node:fs/promises";
import { resolve, extname, sep } from "node:path";
import assert from "node:assert/strict";
const fixture = await worldFixture();
let browser: any, gateway: any, front: ReturnType<typeof createServer> | undefined;
const output = resolve(".local/world-browser");
await mkdir(output, { recursive: true });
try {
  const settingsPath = resolve(output, "settings.json");
  await writeFile(
    settingsPath,
    JSON.stringify({
      host: "127.0.0.1",
      port: fixture.csPort,
      selector_name: "MU Linux Test",
      window_title: "MU Linux Test",
      servers: { 0: "Linux Lorencia" },
      classic_menus: true,
    }),
  );
  const { loadClientResources } = await source("/apps/desktop/client-resources.ts");
  console.log("Loading original client resources");
  const resources = await loadClientResources({ root: clientRoot, settingsPath });
  const { createWebGateway } = await source("/apps/web/gateway.ts");
  const { buildId, resourceId } = JSON.parse(await readFile(resolve(clientRoot, "web-dist/build.json"), "utf8"));
  const origins = [""],
    publicRoot = resolve(clientRoot, "web-dist/public");
  let backendPort = 0;
  front = createServer(async (req, res) => {
    try {
      const path = new URL(req.url ?? "/", "http://local.invalid").pathname;
      if (path === "/" || (path.startsWith(`/client/${buildId}/`) && !path.includes("/resource/"))) {
        const file = resolve(publicRoot, path === "/" ? "index.html" : "." + path);
        if (!file.startsWith(publicRoot + sep) || !(await stat(file).catch(() => null))?.isFile()) {
          res.writeHead(404).end();
          return;
        }
        const types: Record<string, string> = {
          ".js": "text/javascript",
          ".css": "text/css",
          ".jpg": "image/jpeg",
          ".png": "image/png",
          ".wasm": "application/wasm",
          ".html": "text/html",
        };
        res.setHeader("content-type", types[extname(file)] ?? "application/octet-stream");
        res.end(await readFile(file));
        return;
      }
      const proxy = proxyRequest(
        { host: "127.0.0.1", port: backendPort, path: req.url, headers: req.headers, method: req.method },
        (up) => {
          res.writeHead(up.statusCode ?? 502, up.headers);
          up.pipe(res);
        },
      );
      proxy.on("error", () => res.writeHead(502).end());
      req.pipe(proxy);
    } catch {
      res.writeHead(500).end();
    }
  });
  front.on("upgrade", (req, socket, head) => {
    const up = connect(backendPort, "127.0.0.1", () => {
      up.write(
        `${req.method} ${req.url} HTTP/1.1\r\n${Object.entries(req.headers)
          .map(([k, v]) => `${k}: ${v}`)
          .join("\r\n")}\r\n\r\n`,
      );
      up.write(head);
      socket.pipe(up);
      up.pipe(socket);
    });
    up.on("error", () => socket.destroy());
    socket.on("error", () => up.destroy());
    socket.on("close", () => up.destroy());
  });
  gateway = createWebGateway(resources, { buildId, resourceId, origins });
  backendPort = await listen(gateway.server);
  origins[0] = `http://127.0.0.1:${await listen(front)}`;
  const { chromium } = await source("/node_modules/playwright/index.mjs");
  browser = await chromium.launch({ args: ["--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const page = await browser.newPage({ viewport: { width: 1024, height: 800 } }),
    errors: string[] = [];
  page.setDefaultTimeout(45000);
  page.on("console", (message: any) => {
    if (message.type() === "error") console.log("Client console:", message.text());
  });
  page.on("response", (response: any) => {
    if (response.status() >= 400) console.log("HTTP failure:", response.status(), new URL(response.url()).pathname);
  });
  page.on("pageerror", (e: Error) => {
    errors.push(e.message);
    console.log("Browser error:", e.message);
  });
  await page.goto(origins[0]);
  await page.waitForSelector('#stage[data-phase="servers"]');
  console.log("Browser server list ready");
  await page.click(".server-group");
  await page.click(".server-channel");
  await page.waitForSelector('#stage[data-phase="login"]');
  await page.fill("#account", "Audio");
  await page.fill("#password", "TestPass");
  await page.click("#connect");
  await page.waitForSelector('#stage[data-phase="characters"]');
  console.log("Browser authenticated");
  await page.click("#new-character");
  await page.fill("#new-name", "BrowserDW");
  await page.click("#class-left");
  await page.click("#create-ok");
  await page.waitForFunction(
    () =>
      document.querySelector("#stage")?.getAttribute("data-phase") === "characters" &&
      !!document.querySelector("#character-list")?.textContent?.includes("BrowserDW"),
  );
  console.log("Browser created persistent hero");
  await page.click("#character-list .character");
  await page.click("#enter-world");
  await page.waitForSelector('#stage[data-phase="selected"]');
  console.log("Browser hero admitted to world");
  await page.waitForFunction(
    () =>
      document.querySelector("#world-scene")?.getAttribute("data-ready") === "true" ||
      document.querySelector("#world-scene")?.getAttribute("data-error") === "true",
  );
  assert.equal(
    await page.locator("#world-scene").getAttribute("data-error"),
    null,
    (await page.locator("#development-note").textContent()) ?? "Scene load failed",
  );
  await page.waitForSelector('#world-scene[data-ready="true"]');
  await until(async () => fixture.world.actors.size === 1, "Server actor not admitted");
  const actor = [...fixture.world.actors.values()][0]!;
  assert.equal(actor.hero.Name, "BrowserDW");
  await page.waitForTimeout(3000);
  await page.screenshot({ path: resolve(output, "lorencia.png") });
  assert.deepEqual(errors, []);
  const report = {
    clientBuild: buildId,
    flow: ["discover", "login", "create", "select", "Lorencia rendered"],
    hero: actor.hero.Name,
    map: actor.hero.MapNumber,
    x: actor.hero.MapPosX,
    y: actor.hero.MapPosY,
    errors,
  };
  await writeFile(resolve(output, "report.json"), JSON.stringify(report, null, 2) + "\n");
  console.log(JSON.stringify(report));
} catch (error) {
  if (browser) {
    const pages = browser.contexts().flatMap((c: any) => c.pages());
    if (pages[0]) {
      console.log(
        "Failure page:",
        await pages[0]
          .locator("#message")
          .textContent()
          .catch(() => ""),
      );
      await pages[0].screenshot({ path: resolve(output, "failure.png") }).catch(() => {});
    }
  }
  throw error;
} finally {
  await browser?.close();
  await gateway?.close();
  if (front) {
    front.closeAllConnections();
    await new Promise<void>((yes) => front!.close(() => yes()));
  }
  await fixture.close();
}
