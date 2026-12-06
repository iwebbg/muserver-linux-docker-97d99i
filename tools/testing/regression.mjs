import { requireBudget } from "./budget.mjs";
await requireBudget();
import { regressionFiles, regressionPart } from "./regression-files.mjs";
import { mkdir, writeFile } from "node:fs/promises";
import { spawn } from "node:child_process";
const part = process.argv[2] ?? "all";
if (process.argv.length > 3) throw Error("Usage: regression.mjs [all|1/2|2/2]");
const files = await regressionFiles(),
  selected = regressionPart(files, part);
await mkdir(".local/checks", { recursive: true });
if (part !== "all")
  await writeFile(
    `.local/checks/regression-manifest-${part[0]}.json`,
    JSON.stringify({ files, selected, part }) + "\n",
  );
console.log(
  `Regression: all ${files.length} service/tool test files; part ${part}: ${selected.length}, serial execution under shared audio.`,
);
const child = spawn(process.execPath, ["--test", "--test-concurrency=1", ...selected], { stdio: "inherit" });
child.once("error", () => {
  process.exitCode = 1;
});
child.once("exit", (code) => {
  process.exitCode = code ?? 1;
});
