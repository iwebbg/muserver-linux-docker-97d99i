import { readItemCatalog } from "../../dataserver/src/items/catalog.ts";
import { shopStock } from "../../dataserver/src/items/commerce.ts";
import { equipmentPrice } from "../../dataserver/src/items/equipment-price.ts";
import { testInventory } from "../../dataserver/tests/item-fixtures.ts";
import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { worldFixture, source, clientRoot, listen, until } from "./world-fixture.ts";
import { createServer, request as proxyRequest } from "node:http";
import { connect } from "node:net";
import { readFile, writeFile, mkdir, stat, cp, rm } from "node:fs/promises";
import { resolve, extname, sep } from "node:path";
import assert from "node:assert/strict";
const vaultPasswordMode = process.argv.includes("--vault-password");
const vaultMode = process.argv.includes("--vault") || vaultPasswordMode;
const optionsMode = process.argv.includes("--options");
const equipmentMode = process.argv.includes("--equipment") || optionsMode;
const commerceMode = process.argv.includes("--commerce");
const inventoryMode = process.argv.includes("--inventory");
const fixture = await worldFixture();
let browser: any, gateway: any, front: ReturnType<typeof createServer> | undefined;
const output = resolve(
  vaultPasswordMode
    ? ".local/vault-password-browser"
    : vaultMode
      ? ".local/vault-browser"
      : optionsMode
        ? ".local/options-browser"
        : equipmentMode
          ? ".local/equipment-browser"
          : commerceMode
            ? ".local/commerce-browser"
            : inventoryMode
              ? ".local/inventory-browser"
              : ".local/world-browser",
);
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
  // Keep the accepted compiled build stable while the reference client is developed.
  const publicRoot = resolve(output, "compiled-client");
  let manifest = "";
  for (let attempt = 0; attempt < 3; attempt++) {
    manifest = await readFile(resolve(clientRoot, "web-dist/build.json"), "utf8");
    const id = JSON.parse(manifest).buildId;
    await rm(publicRoot, { recursive: true, force: true });
    try {
      await cp(resolve(clientRoot, "web-dist/public"), publicRoot, { recursive: true });
      const after = await readFile(resolve(clientRoot, "web-dist/build.json"), "utf8");
      if (
        after === manifest &&
        (await readFile(resolve(publicRoot, "index.html"), "utf8")).includes(`/client/${id}/browser.js`) &&
        (await stat(resolve(publicRoot, `client/${id}/world-ui.js`))).isFile() &&
        (await stat(resolve(publicRoot, `client/${id}/world-scene.js`))).isFile()
      )
        break;
      if (attempt === 2) throw Error("Client build changed or is incomplete during snapshot");
    } catch (error) {
      if (attempt === 2) throw error;
    }
  }
  const { buildId, resourceId } = JSON.parse(manifest);
  const origins = [""];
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
  const page = await browser.newPage({ viewport: { width: 800, height: 620 } }),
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
  if (inventoryMode || vaultMode)
    await fixture
      .db("Character")
      .where("Name", "BrowserDW")
      .update({ Inventory: testInventory(), Strength: 1000, Dexterity: 1000 });
  if (commerceMode || equipmentMode || vaultMode) {
    const npc = [...fixture.world.merchants.values()].find(
      (m) => m.definition === (vaultMode ? 240 : equipmentMode && !optionsMode ? 251 : 253) && m.map === 0,
    )!;
    await fixture
      .db("Character")
      .where("Name", "BrowserDW")
      .update({ Money: equipmentMode ? 2000000 : 1000, MapPosX: npc.x, MapPosY: npc.y - 1 });
    assert.ok(fixture.world.valid(0, npc.x, npc.y - 1));
  }
  if (vaultPasswordMode)
    await fixture
      .db("warehouse")
      .insert({ AccountID: "Audio", Items: Buffer.alloc(1200, 255), Money: 0, DbVersion: 1, pw: 1234, MultiVault: 1 });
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
  const movementPackets: number[] = [];
  if (commerceMode || equipmentMode || vaultMode) {
    await page.waitForSelector("#loading-screen", { state: "hidden" });
    const npc = [...fixture.world.merchants.values()].find(
        (m) => m.definition === (vaultMode ? 240 : equipmentMode && !optionsMode ? 251 : 253) && m.map === 0,
      )!,
      bounds = await page.locator("#world-scene").boundingBox();
    assert.ok(bounds);
    let picked: { x: number; y: number } | null = null;
    // Hover the actual rendered NPC surface; no injected conversation/session.
    for (let dy = -120; dy <= 120 && !picked; dy += 15) {
      for (let dx = -150; dx <= 150; dx += 15) {
        const point = { x: bounds.x + bounds.width / 2 + dx, y: bounds.y + bounds.height / 2 + dy };
        await page.mouse.move(point.x, point.y);
        if ((await page.locator("#world-scene").getAttribute("data-npc-id")) === String(npc.id)) {
          picked = point;
          break;
        }
      }
    }
    assert.ok(picked, "Merchant must be pickable from its actual rendered model");
    await page.mouse.click(picked.x, picked.y);
    await page.waitForSelector((vaultMode ? "#online-warehouse" : "#online-shop") + '[data-stock-ready="true"]', {
      state: "visible",
    });
    const ui = await page.locator("#online-ui").boundingBox();
    assert.ok(ui);
    const click = async (x: number, y: number) =>
      page.mouse.click(ui.x + (x * ui.width) / 640, ui.y + (y * ui.height) / 480);
    if (vaultMode) {
      await page.waitForFunction(() =>
        [...document.querySelectorAll<HTMLCanvasElement>("canvas[data-icons-ready]")].some(
          (c) => Number(c.dataset.iconsReady) >= 3 && c.dataset.iconsPending === "0",
        ),
      );
      const original = testInventory();
      const itemFee = vaultPasswordMode ? 2 : 1;
      if (vaultPasswordMode)
        await until(
          async () =>
            (await page.evaluate(() => (window as any).muClient.snapshot())).warehouseLock?.authorized === false,
          "Protected bank did not load locked",
        );
      await click(475, 210);
      await page.waitForSelector('#online-ui[data-warehouse-held="0:12"]');
      await click(285, 60);
      await until(
        async () => {
          const state = await page.evaluate(() => (window as any).muClient.snapshot());
          return (
            state.warehouseItemMove?.pending === false &&
            state.npcConversation?.items?.some((i: any) => i.slot === 0 && i.definition === 160) &&
            !state.inventory.some((i: any) => i.slot === 12)
          );
        },
        "Physical warehouse deposit not acknowledged",
        15000,
      );
      const deposited = await fixture.db("warehouse").where("AccountID", "Audio").first();
      assert.deepEqual(deposited.Items.subarray(0, 10), original.subarray(120, 130));
      await page.screenshot({ path: resolve(output, "deposited.png") });
      await page.mouse.move(400, 200);
      await click(285, 60);
      await page.waitForSelector('#online-ui[data-warehouse-held="2:0"]');
      await click(480, 215);
      if (vaultPasswordMode) {
        const pad = page.locator("#warehouse-unlock-dialog");
        await pad.waitFor({ state: "visible" });
        for (const digit of [1, 2, 3, 4]) await pad.locator(`button[data-digit="${digit}"]`).click();
        await page.screenshot({ path: resolve(output, "pin-keypad.png"), timeout: 10000 });
        await pad.locator('[data-action="ok"]').click();
        await pad.waitFor({ state: "hidden" });
      }

      await until(
        async () => {
          const state = await page.evaluate(() => (window as any).muClient.snapshot());
          return (
            state.warehouseItemMove?.pending === false &&
            state.inventory?.some((i: any) => i.slot === 12 && i.definition === 160) &&
            state.npcConversation?.items?.length === 0 &&
            state.entry?.money === 1000 - itemFee
          );
        },
        "Physical warehouse withdrawal/fee not acknowledged",
        15000,
      );
      const saved = await fixture.db("Character").where("Name", "BrowserDW").first();
      assert.deepEqual(saved.Inventory, original);
      assert.equal(saved.Money, 1000 - itemFee);
      assert.deepEqual(
        (await fixture.db("warehouse").where("AccountID", "Audio").first()).Items,
        Buffer.alloc(1200, 255),
      );
      const dialog = page.locator("#warehouse-money-dialog");
      for (const [mode, carried, stored] of [
        [0, 800 - itemFee, 200],
        [1, 1000 - itemFee * 2, 0],
      ]) {
        await page.locator(`#online-warehouse [data-warehouse-mode="${mode}"]`).click();
        await dialog.waitFor({ state: "visible" });
        await dialog.locator("input").fill("200");
        await page.keyboard.press("Enter");
        await dialog.waitFor({ state: "hidden" });
        await until(
          async () => {
            const state = await page.evaluate(() => (window as any).muClient.snapshot());
            return (
              state.warehouseTransfer?.pending === false &&
              state.warehouseTransfer.result === "accepted" &&
              state.entry?.money === carried &&
              state.warehouseMoney === stored
            );
          },
          "Physical Zen transfer not confirmed",
          15000,
        );
      }
      const finalHero = await fixture.db("Character").where("Name", "BrowserDW").first(),
        finalBank = await fixture.db("warehouse").where("AccountID", "Audio").first();
      assert.equal(finalHero.Money, 1000 - itemFee * 2);
      assert.equal(finalBank.Money, 0);
      assert.deepEqual(finalHero.Inventory, original);
      assert.deepEqual(finalBank.Items, Buffer.alloc(1200, 255));
      await page.keyboard.press("Escape");
      await until(
        async () => (await page.evaluate(() => (window as any).muClient.snapshot())).npcConversation === null,
        "Physical Escape did not receive warehouse82",
        15000,
      );
      await page.waitForSelector("#online-warehouse", { state: "hidden" });
      console.log(
        "Physical Vault Keeper click, UI item/Zen deposit/withdrawal, exact PostgreSQL bytes/fees and Escape close passed",
      );
    } else if (equipmentMode) {
      const catalog = await readItemCatalog("/home/zdev/Downloads/muserver 97d+99i/Data"),
        stock = shopStock(catalog, optionsMode ? 5 : 0),
        wanted = optionsMode ? 271 : 4,
        selected = stock.find((row) => (row.bytes[0]! | ((row.bytes[7]! & 128) << 1)) === wanted)!;
      await page.waitForFunction(
        (count: number) =>
          [...document.querySelectorAll<HTMLCanvasElement>("canvas[data-icons-ready]")].some(
            (c) => Number(c.dataset.iconsReady) >= count && c.dataset.iconsPending === "0",
          ),
        stock.length,
      );
      const x = 285 + (selected.slot % 8) * 20,
        y = 60 + Math.floor(selected.slot / 8) * 20;
      await page.mouse.move(ui.x + (x * ui.width) / 640, ui.y + (y * ui.height) / 480);
      await until(
        async () => {
          const text = await page
            .locator('[data-line="price"]')
            .textContent()
            .catch(() => null);
          return text?.replace(/[^0-9]/g, "") === String(selected.buy);
        },
        "Actual shop tooltip must match the charged price",
        15000,
      );
      await click(x, y);
      await until(
        async () => {
          const s = await page.evaluate(() => (window as any).muClient.snapshot());
          return (
            s.shopPurchase?.pending === false &&
            s.entry?.money === 2000000 - selected.buy &&
            s.inventory?.some(
              (i: any) =>
                i.definition === wanted &&
                i.slot === 12 &&
                i.flags === selected.bytes[1] &&
                i.options === selected.bytes[7],
            )
          );
        },
        "Browser skill weapon purchase not confirmed",
        15000,
      );
      const bought = await fixture.db("Character").where("Name", "BrowserDW").first(),
        serial = bought.Inventory.readUInt32BE(123);
      assert.ok(serial > 0);
      await page.waitForFunction(
        (count: number) =>
          [...document.querySelectorAll<HTMLCanvasElement>("canvas[data-icons-ready]")].some(
            (c) => Number(c.dataset.iconsReady) >= count && c.dataset.iconsPending === "0",
          ),
        stock.length + 1,
      );
      await page.screenshot({ path: resolve(output, "purchased.png") });
      await click(475, 210);
      await page.waitForSelector('#online-ui[data-inventory-held="12"]');
      await click(285, 100);
      if (!optionsMode) {
        await page.waitForSelector("#shop-sale-dialog:not([hidden])");
        await page.screenshot({ path: resolve(output, "sale-confirmation.png") });
        await page.click('#shop-sale-dialog [data-sale-answer="accept"]');
      }
      const sale = equipmentPrice(
        catalog.definitions.get(wanted)!,
        selected.bytes[1]!,
        selected.bytes[7]!,
        selected.bytes[2]!,
      )!;
      await until(
        async () => {
          const s = await page.evaluate(() => (window as any).muClient.snapshot());
          return (
            s.shopSale?.result === "sold" &&
            s.entry?.money === 2000000 - selected.buy + sale.sell &&
            s.inventory?.length === 0
          );
        },
        "Browser confirmed weapon sale not received",
        15000,
      );
      const persisted = await fixture.db("Character").where("Name", "BrowserDW").first();
      assert.equal(persisted.Money, 2000000 - selected.buy + sale.sell);
      assert.deepEqual(persisted.Inventory, Buffer.alloc(760, 255));
      assert.equal((await fixture.db.withSchema("mu_runtime").table("item_serials").where("serial", serial)).length, 1);
      console.log(
        optionsMode
          ? "Physical Potion Girl click, native tooltip and additional armor buy/sell committed"
          : "Physical Blacksmith click, native price tooltip, skill sword purchase and confirmed sale committed",
      );
    } else {
      await click(285, 60);
      await until(
        async () => {
          const s = await page.evaluate(() => (window as any).muClient.snapshot());
          return (
            s.shopPurchase?.pending === false &&
            s.entry?.money === 917 &&
            s.inventory?.some((i: any) => i.slot === 12 && i.definition === 449)
          );
        },
        "Browser purchase receipt missing",
        15000,
      );
      await page.waitForFunction(() =>
        [...document.querySelectorAll<HTMLCanvasElement>("canvas[data-icons-ready]")].some(
          (c) => Number(c.dataset.iconsReady) >= 15 && c.dataset.iconsPending === "0",
        ),
      );
      for (const [quantity, money] of [
        [2, 834],
        [3, 751],
      ]) {
        // A receipt can arrive before renderer input state updates on a slow frame.
        await page.waitForTimeout(500);
        await click(285, 60);
        await until(
          async () => {
            const row = await fixture.db("Character").where("Name", "BrowserDW").first();
            return row.Money === money && row.Inventory[122] === quantity;
          },
          "Physical shop click did not commit the expected merged quantity/balance",
          15000,
        );
        await until(
          async () => {
            const s = await page.evaluate(() => (window as any).muClient.snapshot());
            return (
              s.shopPurchase?.pending === false &&
              s.entry?.money === money &&
              s.inventory?.length === 1 &&
              s.inventory[0].slot === 12 &&
              s.inventory[0].durability === quantity
            );
          },
          "Browser did not receive committed merge quantity/balance",
          15000,
        );
      }
      const merged = await fixture.db("Character").where("Name", "BrowserDW").first();
      assert.equal(merged.Money, 751);
      assert.equal(merged.Inventory[122], 3);
      await page.mouse.move(400, 200);
      await click(475, 210);
      await page.waitForSelector('#online-ui[data-inventory-held="12"]', { timeout: 10000 });
      await click(285, 100);
      await until(
        async () => {
          const s = await page.evaluate(() => (window as any).muClient.snapshot());
          return s.shopSale?.result === "sold" && s.entry?.money === 834 && s.inventory?.length === 0;
        },
        "Browser full-stack sale receipt missing",
        15000,
      );
      const persisted = await fixture.db("Character").where("Name", "BrowserDW").first();
      assert.equal(persisted.Money, 834);
      assert.deepEqual(persisted.Inventory, Buffer.alloc(760, 255));
      console.log("Physical NPC click, UI purchase, quantity merges and full-stack sale committed on PostgreSQL");
    }
  } else if (inventoryMode) {
    await page.waitForSelector("#loading-screen", { state: "hidden" });
    await page.keyboard.press("i");
    await page.waitForSelector('#online-ui[data-window="inventory"]');
    await page.waitForFunction(() =>
      [...document.querySelectorAll<HTMLCanvasElement>("canvas[data-icons-ready]")].some(
        (c) => Number(c.dataset.iconsReady) >= 3 && c.dataset.iconsPending === "0",
      ),
    );
    const ui = await page.locator("#online-ui").boundingBox();
    assert.ok(ui);
    const point = (x: number, y: number) => ({ x: ui.x + (x * ui.width) / 640, y: ui.y + (y * ui.height) / 480 });
    const click = async (x: number, y: number) => {
      const at = point(x, y);
      await page.mouse.click(at.x, at.y);
    };
    await click(470, 205);
    await click(490, 205);
    await until(
      async () => {
        const h = await fixture.db("Character").where("Name", "BrowserDW").first();
        return h.Inventory[130] === 160;
      },
      "Real UI bag move was not persisted",
      10000,
    );
    await page.waitForFunction(async () => {
      const s = await (window as any).muClient.snapshot();
      return s.inventoryMove?.pending === false && s.inventory?.some((i: any) => i.slot === 13 && i.definition === 160);
    });
    await page.mouse.move(400, 200);
    await click(490, 205);
    await click(485, 119);
    await until(
      async () => {
        const h = await fixture.db("Character").where("Name", "BrowserDW").first();
        return h.Inventory[0] === 160;
      },
      "Real UI equipment move was not persisted",
      10000,
    );
    await page.waitForFunction(async () => {
      const s = await (window as any).muClient.snapshot();
      return s.inventoryMove?.pending === false && s.inventory?.some((i: any) => i.slot === 0 && i.definition === 160);
    });
    await page.waitForTimeout(1000);
    console.log("Real UI bag move and equipment persisted");
  } else {
    const originalSend = actor.send;
    actor.send = (packet) => {
      if (packet[2] === 0x10 || packet[2] === 0x11) movementPackets.push(packet[2]!);
      originalSend(packet);
    };
    const origin = { x: actor.hero.MapPosX, y: actor.hero.MapPosY };
    await page.waitForSelector("#loading-screen", { state: "hidden" });
    const bounds = await page.locator("#world-scene").boundingBox();
    assert.ok(bounds);
    let screen: { x: number; y: number } | null = null,
      target: { x: number; y: number } | null = null;
    // Use the live renderer's ray picker; do not invent a camera or route.
    for (const [fx, fy] of [
      [0.6, 0.45],
      [0.4, 0.45],
      [0.55, 0.3],
      [0.45, 0.55],
      [0.65, 0.35],
      [0.35, 0.35],
    ]) {
      const point = { x: bounds.x + bounds.width * fx!, y: bounds.y + bounds.height * fy! };
      await page.mouse.move(point.x, point.y);
      await page.waitForTimeout(100);
      const picked = await page
        .locator("#world-scene")
        .evaluate((c: any) => ({ x: Number(c.dataset.targetX), y: Number(c.dataset.targetY) }));
      const distance = Math.max(Math.abs(picked.x - origin.x), Math.abs(picked.y - origin.y));
      if (
        Number.isInteger(picked.x) &&
        Number.isInteger(picked.y) &&
        distance >= 2 &&
        distance <= 8 &&
        fixture.world.valid(0, picked.x, picked.y)
      ) {
        screen = point;
        target = picked;
        break;
      }
    }
    assert.ok(screen && target, "No walkable target from the live renderer ray picker");
    console.log("Real mouse target", JSON.stringify(target));
    await page.mouse.click(screen.x, screen.y);
    await page.waitForFunction(
      () => {
        const c = document.getElementById("world-scene")!;
        return c.dataset.walking === "true" && c.dataset.heroAction === "13";
      },
      undefined,
      { timeout: 10000 },
    );
    console.log("Real UI walking animation observed");
    await page.waitForFunction(
      ({ x, y }: any) => {
        const c = document.getElementById("world-scene")!;
        return (
          c.dataset.walking === "false" &&
          Math.abs(Number(c.dataset.heroX) - (x * 100 + 50)) < 1 &&
          Math.abs(Number(c.dataset.heroY) - (y * 100 + 50)) < 1
        );
      },
      target,
      { timeout: 15000 },
    );
    assert.ok(movementPackets.includes(0x10), "No real mouse-generated movement ACK");
    assert.ok(!movementPackets.includes(0x11), "Walking unexpectedly received a position correction");
    await until(() => actor.hero.MapPosX === target.x && actor.hero.MapPosY === target.y, "Server path did not finish");
  }
  await page.screenshot({ path: resolve(output, "lorencia.png") });
  assert.deepEqual(errors, []);
  const report = {
    clientBuild: buildId,
    flow: vaultMode
      ? [
          "discover",
          "login",
          "create",
          "select",
          "physical Vault Keeper click",
          "UI item deposit",
          ...(vaultPasswordMode ? ["physical PIN keypad unlock"] : []),
          "UI item withdrawal/fee",
          "UI Zen deposit200",
          "UI Zen withdrawal200/fee",
          "PostgreSQL bytes/balances verified",
          "Escape close82",
        ]
      : optionsMode
        ? [
            "discover",
            "login",
            "create",
            "select",
            "physical Potion Girl click",
            "actual native price tooltip",
            "UI additional armor purchase",
            "UI additional armor sale",
            "PostgreSQL commit/serial verified",
          ]
        : equipmentMode
          ? [
              "discover",
              "login",
              "create",
              "select",
              "physical Blacksmith click",
              "actual native price tooltip",
              "UI skill sword purchase",
              "valuable sale confirmation",
              "PostgreSQL commit/serial verified",
            ]
          : commerceMode
            ? [
                "discover",
                "login",
                "create",
                "select",
                "physical NPC click",
                "UI potion purchase",
                "UI whole-batch merges to2 then3",
                "UI full-stack potion sale",
                "PostgreSQL commit verified",
              ]
            : inventoryMode
              ? ["discover", "login", "create", "select", "UI bag move", "UI equip"]
              : ["discover", "login", "create", "select", "Lorencia rendered", "physical click walking animation"],
    movementPackets,
    hero: actor.hero.Name,
    map: actor.hero.MapNumber,
    x: actor.hero.MapPosX,
    y: actor.hero.MapPosY,
    errors,
  };
  await writeFile(resolve(output, "report.json"), JSON.stringify(report, null, 2) + "\n");
  console.log(JSON.stringify(report));
} catch (error) {
  console.log("Browser check failed:", error instanceof Error ? error.message : String(error));
  if (browser) {
    const pages = browser.contexts().flatMap((c: any) => c.pages());
    if (pages[0]) {
      if (vaultMode)
        console.log(
          "Vault failure state:",
          await pages[0]
            .evaluate(async () => {
              const s = await (window as any).muClient.snapshot();
              return {
                message: s.message,
                move: s.warehouseItemMove,
                money: s.entry?.money,
                warehouseMoney: s.warehouseMoney,
                inventory: s.inventory,
                items: s.npcConversation?.items,
                held: document.querySelector("#online-ui")?.getAttribute("data-warehouse-held"),
              };
            })
            .catch(() => null),
        );
      console.log(
        "Failure page:",
        await pages[0]
          .locator("#message")
          .textContent()
          .catch(() => ""),
      );
      await pages[0].screenshot({ path: resolve(output, "failure.png"), timeout: 10000 }).catch(() => {});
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
