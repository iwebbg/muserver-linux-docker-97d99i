import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { readItemCatalog, parseItems, parseShop } from "../src/items/catalog.ts";
import { pathToFileURL } from "node:url";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
test("DarksTeam item definitions and all thirteen eight-column shops preserve dimensions and excellent options", async () => {
  const catalog = await readItemCatalog("/home/zdev/Downloads/muserver 97d+99i/Data");
  assert.ok(catalog.definitions.size > 250);
  assert.equal(catalog.shops.size, 13);
  const kris = catalog.definitions.get(0)!;
  assert.equal(kris.name, "Kris");
  assert.equal(kris.width, 1);
  assert.equal(kris.height, 2);
  assert.equal(kris.strength, 40);
  const axe = catalog.definitions.get(2 * 32 + 12)!;
  assert.equal(axe.name, "Phantom Mace");
  assert.equal(axe.height, 4);
  assert.equal(catalog.shops.get(0)![0]!.level, 9);
  assert.equal(catalog.shops.get(0)![0]!.excellent, 0);
  const [excellent] = parseShop("0 0 3 12 1 1 7 63\nend", catalog.definitions);
  assert.equal(excellent!.excellent, 63);
  assert.equal(excellent!.option, 7);
  assert.throws(() => parseShop("0 0 3 12 1 1 7\nend", catalog.definitions));
  assert.throws(() => parseItems('0\n0 1 2 1 1 1 "Kris" 1\nend'));
  assert.throws(() => parseShop("0 0 0 0 0 0 0 64\nend", catalog.definitions));
  const client = "/home/zdev/Documents/GitHub/iwebbg/muonline-client-97d-99i";
  const { readInventoryMetadata } = await import(pathToFileURL(client + "/apps/desktop/inventory-assets.ts").href);
  const metadata = await readInventoryMetadata(client + "/assets/client");
  const clientItems = new Map<number, any>(metadata.map((i: any) => [i.definition, i]));
  const missing: number[] = [],
    dimensions: number[] = [];
  for (const [id, item] of catalog.definitions) {
    const peer = clientItems.get(id);
    if (!peer) missing.push(id);
    else if (peer.width !== item.width || peer.height !== item.height) dimensions.push(id);
  }
  for (const id of [0, 5 * 32, 7 * 32 + 2, 14 * 32 + 1]) {
    const peer = clientItems.get(id)!;
    assert.equal(peer.width, catalog.definitions.get(id)!.width);
    assert.equal(peer.height, catalog.definitions.get(id)!.height);
  }
  console.log(
    JSON.stringify({
      serverItems: catalog.definitions.size,
      clientItems: clientItems.size,
      missingInClient: missing,
      dimensionDifferences: dimensions,
    }),
  );
});

test("original Windows item resources are audited independently of web-client feature completeness", async () => {
  const server = await readItemCatalog("/home/zdev/Downloads/muserver 97d+99i/Data");
  const webRoot = "/home/zdev/Documents/GitHub/iwebbg/muonline-client-97d-99i";
  const windowsRoot = "/home/zdev/Downloads/DarksTeam 97d99i Client";
  const { readInventoryMetadata } = await import(pathToFileURL(webRoot + "/apps/desktop/inventory-assets.ts").href);
  // Reuse only the read-only binary decoder, not web UI support or gameplay policy.
  const original: any[] = await readInventoryMetadata(windowsRoot);
  const byId = new Map<number, any>(original.map((item) => [item.definition, item]));
  const missing: number[] = [],
    dimensions: number[] = [];
  for (const [id, definition] of server.definitions) {
    const item = byId.get(id);
    if (!item) missing.push(id);
    else if (item.width !== definition.width || item.height !== definition.height) dimensions.push(id);
  }
  assert.deepEqual(missing, [], "every server item must exist in the supplied Windows client's table");
  assert.deepEqual(dimensions, [389], "track the known footprint conflict instead of silently accepting new ones");
  const files = [
    ["windowsLocal", windowsRoot + "/Data/Local/item.bmd"],
    ["windowsItem", windowsRoot + "/Data/Item/item.bmd"],
    ["webLocal", webRoot + "/assets/client/Data/Local/item.bmd"],
  ] as const;
  const resources = await Promise.all(
    files.map(async ([name, path]) => {
      const bytes = await readFile(path);
      return { name, bytes: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") };
    }),
  );
  assert.equal(resources[0]!.sha256, resources[2]!.sha256, "web metadata must match the audited Windows table");
  console.log(
    JSON.stringify({
      originalWindowsItems: original.length,
      missingInWindows: missing,
      windowsDimensionDifferences: dimensions,
      resources,
    }),
  );
});
