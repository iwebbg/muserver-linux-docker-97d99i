import { readdir } from "node:fs/promises";
import { join } from "node:path";
export async function regressionFiles(roots = ["services", "tools"]) {
  const files = [];
  async function discover(directory) {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name);
      if (entry.isDirectory() && !["node_modules", "dist", ".local", ".git"].includes(entry.name)) await discover(path);
      else if (entry.isFile() && /\.test\.(?:ts|mjs)$/.test(entry.name)) files.push(path);
    }
  }
  for (const root of roots) await discover(root);
  return files.sort();
}
export function regressionPart(files, part) {
  if (!["all", "1/2", "2/2"].includes(part)) throw Error("Regression part must be all|1/2|2/2");
  if (!files.length) throw Error("No regression tests found");
  return part === "all" ? files : files.filter((_, i) => i % 2 === Number(part[0]) - 1);
}
