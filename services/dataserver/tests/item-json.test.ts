import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { parseItems, readItemCatalog } from "../src/items/catalog.ts";
import { parseItemDefinitions, readItemDefinitions } from "../src/items/definition-json.ts";
import { shopStock } from "../src/items/commerce.ts";
import { importConfiguration } from "../../../tools/development/import-config.mjs";
const root = "/home/zdev/Downloads/muserver 97d+99i/Data",
  json = "config/items/Item.json",
  original = join(root, "lang/kor/item(Kor).txt");
const document = JSON.parse(await readFile(json, "utf8")),
  rows = document.items;
const documentFor = (items: unknown) => ({ _comment: document._comment, items });
const hash = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
test("all326 named JSON definitions preserve every source attribute, encoding and order", async () => {
  const source = parseItems(new TextDecoder("euc-kr").decode(await readFile(original))),
    definitions = await readItemDefinitions("config/items");
  assert.equal(definitions.size, 326);
  assert.deepEqual([...definitions], [...source]);
  for (const item of definitions.values()) {
    assert.ok(Object.isFrozen(item));
    assert.ok(Object.isFrozen(item.classes));
    assert.ok(Object.isFrozen(item.resistances));
  }
  const isolated = structuredClone(rows);
  const parsed = parseItemDefinitions(documentFor(isolated));
  isolated[0].name = "Changed";
  isolated[0].classes[0] = 0;
  assert.equal(parsed.get(0)!.name, "Kris");
  assert.deepEqual(parsed.get(0)!.classes, source.get(0)!.classes);
});
test("JSON rejects missing/extra fields, duplicate or inconsistent IDs, dimensions, flags and arrays", () => {
  for (const change of [
    (r: any[]) => {
      delete r[0].name;
    },
    (r: any[]) => {
      r[0].typo = 1;
    },
    (r: any[]) => r.push({ ...r[0] }),
    (r: any[]) => {
      r[0].id = 32;
    },
    (r: any[]) => {
      r[0].width = 0;
    },
    (r: any[]) => {
      r[0].height = 9;
    },
    (r: any[]) => {
      r[0].twoHanded = true;
    },
    (r: any[]) => {
      r[0].serial = 1;
    },
    (r: any[]) => {
      r[0].level = -1;
    },
    (r: any[]) => {
      r[0].damageMin = r[0].damageMax + 1;
    },
    (r: any[]) => {
      r[0].name = "bad\nname";
    },
    (r: any[]) => {
      r[0].classes = [3, 0, 0, 0];
    },
    (r: any[]) => {
      r[0].classes = [];
    },
    (r: any[]) => {
      r[0].resistances = [1];
    },
    (r: any[]) => {
      r[0]._comment = 42;
    },
    (r: any[]) => {
      r[0].defense = 1.2;
    },
  ]) {
    const edited = structuredClone(rows);
    change(edited);
    assert.throws(() => parseItemDefinitions(documentFor(edited)), /Item.json/);
  }
  for (const value of [null, {}, [], Array(513).fill(rows[0])])
    assert.throws(() => parseItemDefinitions(value), /Item.json/);
});
test("runtime reads only configured JSON and activates operator edits without touching source or old snapshots", async () => {
  const temp = await mkdtemp(join(tmpdir(), "mu-item-json-")),
    before = hash(await readFile(original));
  try {
    await writeFile(join(temp, "Item.json"), JSON.stringify(documentFor(rows)));
    const current = await readItemCatalog(temp, "config/shops", temp),
      old = shopStock(current, 0)[0]!;
    const edited = structuredClone(rows),
      definition = old.bytes[0]! | ((old.bytes[7]! & 128) << 1);
    edited.find((r: any) => r.id === definition).level += 10;
    await writeFile(join(temp, "Item.json"), JSON.stringify(documentFor(edited)));
    const changed = await readItemCatalog(temp, "config/shops", temp);
    assert.notEqual(shopStock(changed, 0)[0]!.buy, old.buy);
    assert.equal(shopStock(current, 0)[0]!.buy, old.buy);
    await assert.rejects(readItemCatalog(root, "config/shops", join(temp, "missing")), /ENOENT/);
    await writeFile(join(temp, "Item.json"), JSON.stringify(documentFor(rows.filter((r: any) => r.id !== definition))));
    await assert.rejects(readItemCatalog(root, "config/shops", temp), /Invalid shop item/);
    assert.equal(hash(await readFile(original)), before);
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
});
test("definition reader bounds regular-file size and UTF-8 rather than falling back to legacy text", async () => {
  const temp = await mkdtemp(join(tmpdir(), "mu-item-invalid-"));
  try {
    for (const invalid of [Buffer.from([0xff, 0xfe]), Buffer.from("{"), Buffer.alloc(1048577, 32)]) {
      await writeFile(join(temp, "Item.json"), invalid);
      await assert.rejects(readItemDefinitions(temp), /Item.json/);
    }
    await rm(join(temp, "Item.json"));
    const fifo = spawnSync("mkfifo", [join(temp, "Item.json")], { encoding: "utf8" });
    assert.ifError(fifo.error);
    assert.equal(fifo.status, 0);
    await assert.rejects(readItemDefinitions(temp), /Item.json/);
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
});
test("config import converts source to JSON once and retains an existing operator item edit", async () => {
  const temp = await mkdtemp(join(tmpdir(), "mu-item-import-"));
  try {
    await importConfiguration(root, temp);
    assert.deepEqual(JSON.parse(await readFile(join(temp, "items/Item.json"), "utf8")), document);
    const edited = structuredClone(rows);
    edited[0].name = "Operator Kris";
    const text = JSON.stringify(documentFor(edited));
    await writeFile(join(temp, "items/Item.json"), text);
    const result = await importConfiguration(root, temp);
    assert.equal(result.copied, 0);
    assert.equal(await readFile(join(temp, "items/Item.json"), "utf8"), text);
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
});
test("Compose owns a read-only item JSON mount in DataServer with an explicit internal path", () => {
  const result = spawnSync(
    "docker",
    ["compose", "--env-file", "/dev/null", "--profile", "game", "config", "--format", "json"],
    { encoding: "utf8", timeout: 10000, env: { ...process.env, POSTGRES_PASSWORD: "item-json-config" } },
  );
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
  const config = JSON.parse(result.stdout),
    data = config.services["data-server"];
  assert.equal(data.environment.MU_ITEMS_DIR, "/config/items");
  assert.ok(
    data.volumes.some((v: any) => v.target === "/config/items" && v.source === resolve("config/items") && v.read_only),
  );
});
