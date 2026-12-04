import { requireBudget } from "./budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, copyFile, writeFile, readFile, rm, chmod, unlink } from "node:fs/promises";
import { resolve, delimiter } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
test("interactive launchers preserve env, select game services, retain volumes and pass literal arguments from another cwd", async () => {
  const root = await mkdtemp(resolve(tmpdir(), "mu launcher "));
  try {
    const scripts = resolve(root, "docker"),
      bin = resolve(root, "bin"),
      callsPath = resolve(root, "calls.jsonl");
    await mkdir(scripts);
    await mkdir(bin);
    for (const name of ["up", "down", "build", "launcher", "menu"])
      await copyFile(`docker/${name}.sh`, resolve(scripts, `${name}.sh`));
    const marker = resolve(root, "must-not-execute"),
      literal = `$(touch "${marker}")`,
      env = `POSTGRES_PASSWORD=test\nUNTRUSTED=${literal}\n`;
    await writeFile(resolve(root, ".env"), env);
    await writeFile(
      resolve(bin, "docker"),
      `#!/usr/bin/env node\nrequire('node:fs').appendFileSync(process.env.MU_LAUNCHER_CALLS,JSON.stringify(process.argv.slice(2))+'\\n');\n`,
    );
    await chmod(resolve(bin, "docker"), 0o755);
    const run = (action, args = [], input = "") =>
      spawnSync("bash", [resolve(scripts, `${action}.sh`), ...args], {
        cwd: tmpdir(),
        input,
        encoding: "utf8",
        timeout: 5000,
        env: { ...process.env, PATH: bin + delimiter + process.env.PATH, MU_LAUNCHER_CALLS: callsPath },
      });
    const calls = async () =>
      (await readFile(callsPath, "utf8"))
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line));
    for (const action of ["up", "down", "build"]) {
      const start = [
        "compose",
        "--project-directory",
        root,
        "--env-file",
        resolve(root, ".env"),
        "-f",
        resolve(root, "compose.yaml"),
        "--profile",
        "game",
        action,
      ];
      const tail = action === "up" ? ["-d", "--build"] : [];
      const result = run(action, ["all"]);
      assert.equal(result.status, 0, result.stderr);
      assert.deepEqual((await calls()).at(-1), [...start, ...tail]);
      assert.equal(run(action, [], "\n").status, 0);
      assert.deepEqual((await calls()).at(-1), [...start, ...tail]);
      const before = (await calls()).length;
      assert.equal(run(action, ["--help"]).status, 0);
      assert.equal(run(action, [], "0\n").status, 130);
      assert.equal(run(action).status, 130);
      assert.equal(run(action, [], "999\n").status, 2);
      assert.equal(run(action, ["unknown-service"]).status, 2);
      assert.equal((await calls()).length, before);
      const options =
        action === "up"
          ? ["--no-build", "--scale", literal]
          : action === "build"
            ? ["--build-arg", literal]
            : ["--timeout", literal];
      assert.equal(run(action, ["all", ...options]).status, 0);
      assert.deepEqual((await calls()).at(-1), [...start, ...(action === "up" ? ["-d"] : []), ...options]);
      if (action !== "down") {
        assert.equal(run(action, [], "5\n").status, 0);
        assert.equal((await calls()).at(-1).at(-1), "game-server");
        assert.equal(run(action, ["game-server", ...options]).status, 0);
        assert.deepEqual((await calls()).at(-1), [
          ...start,
          ...(action === "up" ? ["-d"] : []),
          ...options,
          "game-server",
        ]);
      }
      assert.equal(await readFile(resolve(root, ".env"), "utf8"), env);
      await assert.rejects(readFile(marker));
    }
    assert.equal(run("menu", [], "0\n").status, 0);
    assert.equal(run("menu", [], "1\n1\n0\n").status, 0);
    assert.ok((await calls()).at(-1).includes("up"));
    await unlink(resolve(root, ".env"));
    const before = (await calls()).length;
    for (const action of ["up", "down", "build"]) assert.equal(run(action, ["all"]).status, 1);
    assert.equal((await calls()).length, before, "Missing env must not launch Docker");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
