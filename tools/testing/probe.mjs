import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { requireBudget } from "./budget.mjs";
const budget = await requireBudget();
const child = spawnSync(
  process.execPath,
  [
    "--input-type=module",
    "-e",
    "import {requireBudget} from './tools/testing/budget.mjs'; console.log((await requireBudget()).cgroup)",
  ],
  { encoding: "utf8", timeout: 3000 },
);
assert.equal(child.status, 0, child.stderr);
assert.equal(child.stdout.trim(), budget.cgroup);
console.log("PASS: actual kernel caps, live shared audio lease and child inheritance");
