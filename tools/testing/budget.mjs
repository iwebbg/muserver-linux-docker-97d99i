import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { resourceProfile } from "./resource-profiles.mjs";
export async function requireBudget() {
  const cg = (await readFile("/proc/self/cgroup", "utf8")).trim();
  const match = /^0::\/.*\/mu-agent-audio-check-(\d+)-\d+\.scope$/.exec(cg);
  if (!match) throw Error("Run through tools/testing/limited-check.mjs (audio); no unrestricted checks");
  const profile = resourceProfile("audio");
  const path = resolve("/sys/fs/cgroup", "." + cg.slice(3));
  const value = async (name) => (await readFile(resolve(path, name), "utf8")).trim();
  const limits = Object.fromEntries(
    await Promise.all(
      ["memory.max", "memory.high", "memory.swap.max", "cpu.max", "pids.max"].map(async (name) => [
        name,
        await value(name),
      ]),
    ),
  );
  const [quota, period] = limits["cpu.max"].split(" ").map(Number);
  if (
    limits["memory.max"] !== profile.memoryMax ||
    limits["memory.high"] !== profile.memoryHigh ||
    limits["memory.swap.max"] !== "0" ||
    limits["pids.max"] !== "512" ||
    !(quota > 0 && period > 0 && quota / period === profile.quota / 100)
  )
    throw Error("Kernel budget mismatch");
  const uid = process.getuid(),
    base = `/tmp/mu-test-${uid}-audio.lock`;
  const owner = JSON.parse(await readFile(`${base}/owner.json`, "utf8"));
  const registry = JSON.parse(await readFile(`/tmp/mu-offline-graphics-${uid}.lock/profiles-v1.json`, "utf8"));
  const entry = JSON.parse(await readFile(`/tmp/mu-offline-graphics-${uid}.lock/audio.json`, "utf8"));
  if (
    owner.uid !== uid ||
    owner.schema !== 1 ||
    owner.profile !== "audio" ||
    owner.pid !== Number(match[1]) ||
    typeof owner.token !== "string" ||
    !owner.token ||
    JSON.stringify(owner) !== JSON.stringify(entry) ||
    registry.kind !== "mu-test-profiles" ||
    registry.schema !== 1 ||
    registry.uid !== uid
  )
    throw Error("Live audio lease mismatch");
  process.kill(owner.pid, 0);
  return { path, limits, cgroup: cg };
}
