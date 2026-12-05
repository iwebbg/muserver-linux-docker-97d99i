import { requireBudget } from "./budget.mjs";
await requireBudget();
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { spawn } from "node:child_process";
const files = [];
async function discover(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory() && !["node_modules", "dist", ".local", ".git"].includes(entry.name)) await discover(path);
    else if (entry.isFile() && /\.test\.(?:ts|mjs)$/.test(entry.name)) files.push(path);
  }
}
await discover("services");
await discover("tools");
files.sort();
if (!files.length) throw Error("No regression tests found");
console.log(`Regression: all ${files.length} service/tool test files, serial file execution under shared audio.`);
const child = spawn(process.execPath, ["--test", "--test-concurrency=1", ...files], { stdio: "inherit" });
child.once("error", () => {
  process.exitCode = 1;
});
child.once("exit", (code) => {
  process.exitCode = code ?? 1;
});
