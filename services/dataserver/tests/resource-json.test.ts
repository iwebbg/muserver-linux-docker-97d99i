import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile, mkdtemp, cp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { readItemCatalog, parseShop } from "../src/items/catalog.ts";
import { readItemDefinitions } from "../src/items/definition-json.ts";
import { parseShopDocument, readShopDocument } from "../src/items/shop-json.ts";
import { shopStock } from "../src/items/commerce.ts";
import { spawnSync } from "node:child_process";
import { validateConfiguration } from "../../../tools/development/validate-config.mjs";
const root = "/home/zdev/Downloads/muserver 97d+99i/Data",
  definitions = await readItemDefinitions("config/items");
test("all13 commented JSON shops preserve every row, slot, stock byte and price from the text reference", async () => {
  const catalog = await readItemCatalog("missing-source");
  for (let id = 0; id <= 12; id++) {
    const document = JSON.parse(await readFile(`config/shops/shop${id}.json`, "utf8")),
      legacy = parseShop(await readFile(join(root, `shop${id}.txt`), "utf8"), definitions),
      current = catalog.shops.get(id)!;
    assert.equal(Object.keys(document)[0], "_comment");
    assert.ok(document._comment.includes(`shop${id}:`));
    assert.ok(
      document.items.every(
        (r: any) =>
          typeof r._comment === "string" && r._comment.includes(definitions.get(r.group * 32 + r.index)!.name),
      ),
    );
    assert.deepEqual(current, legacy);
    assert.deepEqual(shopStock(catalog, id), shopStock({ ...catalog, shops: new Map([[id, legacy]]) }, id));
    const clone = structuredClone(document);
    clone._comment = "Changed header";
    for (const row of clone.items) row._comment = "Changed annotation";
    assert.deepEqual(parseShopDocument(clone, definitions), current);
    assert.ok(Object.isFrozen(current));
    assert.ok(current.every(Object.isFrozen));
  }
});
test("shop schema identifies row/field errors, limits counts, rejects unknown references and keeps duplicate rows", async () => {
  const original = JSON.parse(await readFile("config/shops/shop5.json", "utf8"));
  for (const [key, value] of Object.entries({
    group: 16,
    index: 32,
    level: 16,
    durability: 256,
    skill: 2,
    luck: -1,
    option: 8,
    excellent: 64,
    _comment: 42,
    typo: 1,
  })) {
    const document = structuredClone(original);
    document.items[0][key] = value;
    assert.throws(() => parseShopDocument(document, definitions, "shop5.json"), /shop5.json.*items\[0\]/);
  }
  const missing = structuredClone(original);
  delete missing.items[0].skill;
  assert.throws(() => parseShopDocument(missing, definitions), /fields/);
  const unknown = structuredClone(original);
  unknown.items[0].group = 15;
  unknown.items[0].index = 31;
  assert.throws(() => parseShopDocument(unknown, definitions), /unknown item/);
  assert.throws(
    () => parseShopDocument({ ...original, items: Array(121).fill(original.items[0]) }, definitions),
    /120/,
  );
  const duplicate = parseShopDocument({ ...original, items: [original.items[0], original.items[0]] }, definitions);
  assert.equal(duplicate.length, 2);
});
test("runtime requires JSON, isolates snapshots and activates stock edits with no text fallback", async () => {
  const temp = await mkdtemp(join(tmpdir(), "mu-shops-json-"));
  try {
    await cp("config/shops", temp, { recursive: true });
    const old = await readItemCatalog(root, temp),
      document = JSON.parse(await readFile(join(temp, "shop5.json"), "utf8"));
    document.items = document.items.slice(0, 1);
    document.items[0].durability = 2;
    await writeFile(join(temp, "shop5.json"), JSON.stringify(document));
    const next = await readItemCatalog(root, temp);
    assert.equal(next.shops.get(5)!.length, 1);
    assert.equal(next.shops.get(5)![0]!.durability, 2);
    assert.ok(old.shops.get(5)!.length > 1);
    await rm(join(temp, "shop5.json"));
    await writeFile(join(temp, "shop5.txt"), await readFile(join(root, "shop5.txt")));
    await assert.rejects(readItemCatalog(root, temp), /ENOENT/);
    await writeFile(join(temp, "shop55.json"), "{}");
    await assert.rejects(readItemCatalog(root, temp), /Unexpected shop file/);
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
});
test("shop JSON reader refuses bad UTF-8/oversize/FIFO and reports the file path", async () => {
  const temp = await mkdtemp(join(tmpdir(), "mu-shop-invalid-"));
  try {
    for (const bytes of [Buffer.from([255]), Buffer.from("{"), Buffer.alloc(1048577)]) {
      await writeFile(join(temp, "shop0.json"), bytes);
      await assert.rejects(readShopDocument(temp, 0, definitions), /shop0.json/);
    }
    await rm(join(temp, "shop0.json"));
    const fifo = spawnSync("mkfifo", [join(temp, "shop0.json")]);
    assert.equal(fifo.status, 0);
    await assert.rejects(readShopDocument(temp, 0, definitions), /shop0.json/);
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
});
test("operator validator checks the complete JSON configuration and fails with an actionable location", async () => {
  const result = await validateConfiguration();
  assert.equal(result.items, 326);
  assert.equal(result.skills, 45);
  assert.equal(result.shops, 13);
  assert.equal(result.eventBags, 12);
  assert.equal(result.eventDropsActive, false);
  const temp = await mkdtemp(join(tmpdir(), "mu-config-validate-"));
  try {
    for (const folder of ["items", "shops", "eventitembags", "skills"])
      await cp(`config/${folder}`, join(temp, folder), { recursive: true });
    const good = spawnSync(process.execPath, ["tools/development/validate-config.mjs", temp], {
      encoding: "utf8",
      timeout: 10000,
    });
    assert.equal(good.status, 0, good.stderr);
    assert.deepEqual(JSON.parse(good.stdout), result);
    const path = join(temp, "eventitembags/eventitembag8.json"),
      document = JSON.parse(await readFile(path, "utf8"));
    document.items[0].excellent = 2;
    await writeFile(path, JSON.stringify(document));
    const bad = spawnSync(process.execPath, ["tools/development/validate-config.mjs", temp], {
      encoding: "utf8",
      timeout: 10000,
    });
    assert.equal(bad.status, 1);
    assert.match(bad.stderr, /eventitembag8.json.*items\[0\].excellent/);
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
});
