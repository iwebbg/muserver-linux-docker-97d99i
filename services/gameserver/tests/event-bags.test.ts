import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile, mkdtemp, cp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { readItemDefinitions } from "../../dataserver/src/items/definition-json.ts";
import { eventBagNames, parseEventBagDocument, readEventBags } from "../src/events/item-bags.ts";
import { eventBagDocument } from "../../../tools/development/resource-documents.mjs";
const definitions = await readItemDefinitions("config/items"),
  root = "/home/zdev/Downloads/muserver 97d+99i/Data";
test("all12 named/commented bag JSON files preserve all six source columns, row order and duplicate weights", async () => {
  const bags = await readEventBags("config/eventitembags", definitions);
  for (const name of eventBagNames) {
    const document = JSON.parse(await readFile(`config/eventitembags/${name}.json`, "utf8")),
      text = await readFile(join(root, name + ".txt"), "utf8");
    const rows = text
      .split(/\r?\n/)
      .map((line) => line.split("//")[0]!.trim())
      .filter(Boolean)
      .map((line) => line.split(/\s+/).map(Number));
    assert.equal(Object.keys(document)[0], "_comment");
    assert.ok(document._comment.includes(name));
    assert.ok(document.items.every((r: any) => r._comment.includes(definitions.get(r.group * 32 + r.index)!.name)));
    assert.deepEqual(
      bags.get(name)!.map((r) => [r.group, r.index, r.level, r.skill, r.excellent, r.option]),
      rows,
    );
    assert.deepEqual(parseEventBagDocument(eventBagDocument(text, name, definitions), definitions), bags.get(name));
    assert.ok(Object.isFrozen(bags.get(name)));
    assert.ok(bags.get(name)!.every(Object.isFrozen));
  }
  assert.ok(bags.get("eventitembag8")!.every((r) => r.excellent === 1));
  const document = JSON.parse(await readFile("config/eventitembags/eventitembag.json", "utf8"));
  document.items = [document.items[0], document.items[0]];
  assert.equal(parseEventBagDocument(document, definitions).length, 2, "duplicate rows retain source selection weight");
});
test("bag schema rejects ambiguous luck, typos, unknown definitions and invalid bounds with row/field context", async () => {
  const original = JSON.parse(await readFile("config/eventitembags/eventitembag.json", "utf8"));
  for (const [key, value] of Object.entries({
    group: 16,
    index: 32,
    level: 16,
    skill: 2,
    excellent: 2,
    option: 8,
    luck: 1,
    _comment: null,
  })) {
    const document = structuredClone(original);
    document.items[0][key] = value;
    assert.throws(
      () => parseEventBagDocument(document, definitions, "eventitembag.json"),
      /eventitembag.json.*items\[0\]/,
    );
  }
  const unknown = structuredClone(original);
  unknown.items[0].group = 15;
  unknown.items[0].index = 31;
  assert.throws(() => parseEventBagDocument(unknown, definitions), /unknown item/);
  const missing = structuredClone(original);
  delete missing.items[0].excellent;
  assert.throws(() => parseEventBagDocument(missing, definitions), /fields/);
  assert.throws(
    () => parseEventBagDocument({ ...original, items: Array(101).fill(original.items[0]) }, definitions),
    /100/,
  );
  for (const input of [null, [], { item: [] }, { items: "bad" }, { items: [], _comment: 5 }])
    assert.throws(() => parseEventBagDocument(input, definitions));
  const valid = parseEventBagDocument(original, definitions);
  original.items[0].group = 0;
  assert.equal(valid[0]!.group, 12);
});
test("bag loading rejects missing JSON, malformed UTF-8, oversize and misspelled filenames without text fallback", async () => {
  const temp = await mkdtemp(join(tmpdir(), "mu-event-json-"));
  try {
    await cp("config/eventitembags", temp, { recursive: true });
    const path = join(temp, "eventitembag.json");
    for (const bytes of [Buffer.from([255]), Buffer.from("{"), Buffer.alloc(1048577)]) {
      await writeFile(path, bytes);
      await assert.rejects(readEventBags(temp, definitions), /eventitembag.json/);
    }
    await rm(path);
    await writeFile(join(temp, "eventitembag.txt"), await readFile(join(root, "eventitembag.txt")));
    await assert.rejects(readEventBags(temp, definitions), /ENOENT/);
    await writeFile(join(temp, "eventitembag1.json"), "{}");
    await assert.rejects(readEventBags(temp, definitions), /Unexpected event bag file/);
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
});
