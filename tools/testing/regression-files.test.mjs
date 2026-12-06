import { requireBudget } from "./budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { regressionFiles, regressionPart } from "./regression-files.mjs";
test("regression discovery includes every supported test while excluding generated/dependency/reference paths", async () => {
  const root = await mkdtemp(join(tmpdir(), "mu-regression-files-"));
  try {
    for (const path of [
      "services/a/one.test.ts",
      "services/b/two.test.mjs",
      "tools/three.test.mjs",
      "services/a/src.ts",
      "services/a/no.test.js",
      ...["node_modules", "dist", ".local", ".git"].map((dir) => `services/${dir}/skip.test.ts`),
    ]) {
      await mkdir(join(root, path, ".."), { recursive: true });
      await writeFile(join(root, path), "");
    }
    assert.deepEqual(
      await regressionFiles([join(root, "services"), join(root, "tools")]),
      ["services/a/one.test.ts", "services/b/two.test.mjs", "tools/three.test.mjs"].map((p) => join(root, p)),
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
test("sequential audio parts cover the complete sorted manifest exactly once for even/odd suite sizes", () => {
  for (const count of [2, 3, 77, 100, 101]) {
    const files = Array.from({ length: count }, (_, i) => String(i).padStart(3, "0")),
      a = regressionPart(files, "1/2"),
      b = regressionPart(files, "2/2");
    assert.deepEqual([...a, ...b].sort(), files);
    assert.equal(new Set([...a, ...b]).size, count);
    assert.ok(Math.abs(a.length - b.length) <= 1);
    assert.deepEqual(regressionPart(files, "all"), files);
  }
  for (const part of ["", "0/2", "3/2", "1/3"]) assert.throws(() => regressionPart(["test"], part));
  assert.throws(() => regressionPart([], "all"), /No regression tests/);
});
