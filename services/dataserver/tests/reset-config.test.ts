import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { cp, mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { parseResetRules, readResetRuleTables } from "../src/config/reset-rules.ts";
import type { ResetRule, GrandResetRule } from "../src/config/reset-rules.ts";
const directory = resolve("config/commands"),
  source = "/home/zdev/Downloads/muserver 97d+99i/DTData";
async function raw(grand = false) {
  return JSON.parse(await readFile(join(directory, grand ? "GrandResetSystem.json" : "ResetSystem.json"), "utf8"));
}
async function temporary(work: (path: string) => Promise<void>) {
  const path = await mkdtemp(join(tmpdir(), "mu-reset-config-"));
  try {
    await cp(directory, path, { recursive: true });
    await work(path);
  } finally {
    await rm(path, { recursive: true, force: true });
  }
}
function sourceColumns(row: ResetRule | GrandResetRule) {
  const grand = "minGrandResets" in row;
  const columns: (number | string)[] = [
    row.classCode,
    grand ? row.minGrandResets : row.minResets,
    grand ? row.maxGrandResets : row.maxResets,
    row.normal.minLevel,
    row.vip.minLevel,
  ];
  if (grand) columns.push(row.normal.requiredResets, row.vip.requiredResets);
  for (const key of [
    "price",
    "priceFormula",
    "resetStats",
    "bonusPoints",
    "bonusPointsFormula",
    "bonusCredits",
    "requireEmptyInventory",
    "clearInventory",
    "requireItem",
  ] as const)
    columns.push(row.normal[key], row.vip[key]);
  const item = row.requiredItem;
  columns.push(item.group, item.index, item.name, item.level, item.count, row.clearPlayerKills);
  return columns;
}
test("checked-in JSON retains every source column and all normal/VIP defaults", async () => {
  const tables = await readResetRuleTables(directory);
  for (const [name, rows, width] of [
    ["ResetSystem", tables.reset, 29],
    ["GrandResetSystem", tables.grandReset, 31],
  ] as const) {
    // Test-only source comparison, not a runtime .dat reader/importer.
    const lines = (await readFile(join(source, `${name}.dat`), "utf8"))
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith("//"));
    assert.equal(rows.length, lines.length);
    for (let i = 0; i < rows.length; i++) {
      const columns = lines[i]!.match(/"[^"]*"|\S+/g)!.map((token) =>
        token.startsWith('"') ? JSON.parse(token) : Number(token),
      );
      assert.equal(columns.length, width);
      assert.deepEqual(sourceColumns(rows[i]!), columns);
    }
  }
  assert.ok(Object.isFrozen(tables) && Object.isFrozen(tables.reset) && Object.isFrozen(tables.grandReset));
});
test("operator JSON edits preserve ordered named rules, numeric flags, sentinels and immutable snapshots", async () => {
  await temporary(async (path) => {
    const rows = await raw();
    rows[0].classCode = 17;
    rows[0].minResets = -1;
    rows[0].maxResets = -1;
    rows[0].normal.price = 123;
    rows[0].normal.bonusPointsFormula = 6;
    rows[0].vip.bonusPointsFormula = 5;
    rows[0].vip.requireItem = 1;
    rows[0].requiredItem = { group: 14, index: 13, name: "Jewel of Bless", level: 0, count: 2 };
    rows.push({ ...structuredClone(rows[0]), classCode: 33 });
    await writeFile(join(path, "ResetSystem.json"), JSON.stringify(rows));
    const loaded = await readResetRuleTables(path);
    assert.deepEqual(loaded.reset, rows);
    for (const row of loaded.reset) {
      assert.ok(
        Object.isFrozen(row) &&
          Object.isFrozen(row.normal) &&
          Object.isFrozen(row.vip) &&
          Object.isFrozen(row.requiredItem),
      );
      assert.throws(() => {
        (row.normal as { price: number }).price = 999;
      }, TypeError);
    }
    rows[0].normal.price = 456;
    await writeFile(join(path, "ResetSystem.json"), JSON.stringify(rows));
    assert.equal(loaded.reset[0]!.normal.price, 123, "loaded policy has process-lifetime snapshot semantics");
    assert.equal((await readResetRuleTables(path)).reset[0]!.normal.price, 456);
    assert.deepEqual(parseResetRules([]), []);
  });
});
test("rule validation rejects unknown/missing fields, invalid types, ranges and inconsistent requirements", async () => {
  for (const grand of [false, true]) {
    const rows = await raw(grand);
    const parse = (input: unknown) => (grand ? parseResetRules(input, true) : parseResetRules(input));
    for (const input of [null, {}, 1, "[]", Array(1001).fill(rows[0])]) assert.throws(() => parse(input));
    const failures: [(row: any) => void, string][] = [
      [
        (r) => {
          r.unknown = 1;
        },
        "System.json",
      ],
      [
        (r) => {
          delete r.vip;
        },
        "System.json",
      ],
      [
        (r) => {
          r.classCode = 2;
        },
        "classCode",
      ],
      [
        (r) => {
          r.classCode = "0";
        },
        "classCode",
      ],
      [
        (r) => {
          r.normal = null;
        },
        "normal",
      ],
      [
        (r) => {
          r.normal.minLevel = 401;
        },
        "minLevel",
      ],
      [
        (r) => {
          r.normal.price = -1;
        },
        "price",
      ],
      [
        (r) => {
          r.normal.price = 2000000001;
        },
        "price",
      ],
      [
        (r) => {
          r.normal.priceFormula = 2;
        },
        "priceFormula",
      ],
      [
        (r) => {
          r.normal.resetStats = true;
        },
        "resetStats",
      ],
      [
        (r) => {
          r.vip.bonusPoints = 1.5;
        },
        "bonusPoints",
      ],
      [
        (r) => {
          r.vip.bonusPointsFormula = 8;
        },
        "bonusPointsFormula",
      ],
      [
        (r) => {
          r.normal.bonusCredits = 2147483648;
        },
        "bonusCredits",
      ],
      [
        (r) => {
          r.normal.requireEmptyInventory = 3;
        },
        "requireEmptyInventory",
      ],
      [
        (r) => {
          r.vip.clearInventory = -1;
        },
        "clearInventory",
      ],
      [
        (r) => {
          r.vip.requireItem = 2;
        },
        "requireItem",
      ],
      [
        (r) => {
          r.vip.requireItem = 1;
        },
        "requiredItem.count",
      ],
      [
        (r) => {
          r.requiredItem.name = "secret\n";
        },
        "requiredItem.name",
      ],
      [
        (r) => {
          r.requiredItem.index = 32;
        },
        "requiredItem.index",
      ],
      [
        (r) => {
          r.requiredItem.group = 16;
        },
        "requiredItem.group",
      ],
      [
        (r) => {
          r.requiredItem.level = 16;
        },
        "requiredItem.level",
      ],
      [
        (r) => {
          r.requiredItem.count = -1;
        },
        "requiredItem.count",
      ],
      [
        (r) => {
          r.clearPlayerKills = 2;
        },
        "clearPlayerKills",
      ],
      [
        (r) => {
          r.normal.typodPrice = 10;
        },
        "normal",
      ],
    ];
    const minKey = grand ? "minGrandResets" : "minResets",
      maxKey = grand ? "maxGrandResets" : "maxResets";
    failures.push(
      [
        (r) => {
          r[minKey] = -2;
        },
        minKey,
      ],
      [
        (r) => {
          r[minKey] = 1000;
          r[maxKey] = 999;
        },
        maxKey,
      ],
    );
    if (grand)
      failures.push([
        (r) => {
          r.normal.requiredResets = -1;
        },
        "requiredResets",
      ]);
    for (const [mutate, field] of failures) {
      const changed = structuredClone(rows);
      mutate(changed[0]);
      assert.throws(
        () => parse(changed),
        (error: Error) => error.message.includes(field),
        field,
      );
    }
  }
});
test("file reads fail closed for absent/malformed/oversized/non-UTF8 resources, with no .dat fallback", async () => {
  await temporary(async (path) => {
    const file = join(path, "ResetSystem.json"),
      good = await readFile(file);
    await writeFile(join(path, "ResetSystem.dat"), "-1 0 999\n");
    for (const bad of [
      Buffer.from('{ "password": "do-not-echo-this"'),
      Buffer.alloc(1048577, 32),
      Buffer.from([0xff, 0xfe]),
    ]) {
      await writeFile(file, bad);
      await assert.rejects(
        readResetRuleTables(path),
        (error: Error) => error.message.includes("ResetSystem.json") && !error.message.includes("do-not-echo-this"),
      );
    }
    await rm(file);
    await assert.rejects(readResetRuleTables(path), /ENOENT/);
    await mkdir(file);
    await assert.rejects(readResetRuleTables(path), /ResetSystem.json/);
    await rm(file, { recursive: true });
    await writeFile(file, good);
    await rm(join(path, "GrandResetSystem.json"));
    await assert.rejects(readResetRuleTables(path), /GrandResetSystem.json/);
  });
});
test("DataServer startup validates JSON before database connection or listener creation", async () => {
  await temporary(async (path) => {
    await writeFile(join(path, "ResetSystem.json"), "bad-json");
    const out = spawnSync(process.execPath, ["src/main.ts"], {
      cwd: resolve("services/dataserver"),
      encoding: "utf8",
      timeout: 5000,
      env: {
        ...process.env,
        AUTH_SHARED_SECRET: "reset-validation-test-secret-00000",
        DATA_PORT: "55960",
        MU_COMMANDS_DIR: path,
        PGHOST: "127.0.0.1",
        PGPORT: "1",
      },
    });
    assert.ifError(out.error);
    assert.notEqual(out.status, 0);
    assert.match(out.stderr, /Invalid reset rules: .*ResetSystem.json/);
    assert.doesNotMatch(out.stderr, /ECONNREFUSED/);
    assert.doesNotMatch(out.stdout, /listening/);
  });
});
test("Compose supplies the read-only command JSON mount to DataServer (reset rules) and GameServer (/move) without launching containers", () => {
  const out = spawnSync("docker", ["compose", "--profile", "game", "config", "--format", "json"], {
    encoding: "utf8",
    timeout: 10000,
    env: { ...process.env, POSTGRES_PASSWORD: "reset-config-only" },
  });
  assert.ifError(out.error);
  assert.equal(out.status, 0);
  const config = JSON.parse(out.stdout),
    data = config.services["data-server"];
  assert.equal(data.environment.MU_COMMANDS_DIR, "/config/commands");
  assert.ok(
    data.volumes.some(
      (volume: any) =>
        volume.type === "bind" &&
        volume.source === directory &&
        volume.target === "/config/commands" &&
        volume.read_only,
    ),
  );
  const game = config.services["game-server"];
  assert.equal(game.environment.MU_COMMANDS_DIR, "/config/commands");
  assert.ok(
    game.volumes.some(
      (volume: any) =>
        volume.type === "bind" &&
        volume.source === directory &&
        volume.target === "/config/commands" &&
        volume.read_only,
    ),
  );
});
