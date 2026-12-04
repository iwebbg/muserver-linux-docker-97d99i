import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { readItemCatalog, parseItems, parseShop } from "../src/items/catalog.ts";
import { pathToFileURL } from "node:url";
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
