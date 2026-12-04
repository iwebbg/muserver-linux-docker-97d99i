import { requireBudget } from "./budget.mjs";
await requireBudget();
import { spawnSync } from "node:child_process";
import { mkdir, readdir } from "node:fs/promises";
import { resolve } from "node:path";
const download = resolve(".local/postgres-download"),
  target = resolve(".local/postgres");
await mkdir(download, { recursive: true });
await mkdir(target, { recursive: true });
function run(cmd, args) {
  const out = spawnSync(cmd, args, { cwd: download, stdio: "inherit", timeout: 90000 });
  if (out.status !== 0) throw Error(`${cmd} failed: ${out.error?.message ?? out.status}`);
}
// Download/extract only: never apt install, sudo, system service, Docker or host DB.
run("apt-get", ["download", "postgresql-18", "postgresql-client-18", "libpq5"]);
for (const name of await readdir(download)) if (name.endsWith(".deb")) run("dpkg-deb", ["--extract", name, target]);
const checked = spawnSync("ldd", [resolve(target, "usr/lib/postgresql/18/bin/initdb")], {
  env: { ...process.env, LD_LIBRARY_PATH: resolve(target, "usr/lib/x86_64-linux-gnu") },
  encoding: "utf8",
});
if (checked.status !== 0 || checked.stdout.includes("not found")) throw Error(checked.stdout + checked.stderr);
console.log(checked.stdout);
console.log("Local PostgreSQL test tools extracted; no system installation");
