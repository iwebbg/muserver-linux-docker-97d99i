/** Owner 2026-11-30: three independent 15 decimal GB / 25% CPU test profiles. */
import { cpus } from "node:os";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile, unlink, rmdir, readdir, lstat } from "node:fs/promises";
import { join } from "node:path";
export const profileNames = Object.freeze(["audio", "agent-2", "agent-3"]);
export function resourceProfile(name) {
  if (!profileNames.includes(name)) throw Error(`Unknown resource profile: ${name}; choose ${profileNames.join("|")}`);
  return Object.freeze({
    name,
    memoryMax: "14999998464",
    memoryHigh: "11999997952",
    memoryThreshold: 13500000000,
    cpuPercent: 25,
    quota: cpus().length * 25,
  });
}
export function profileArguments(args) {
  let name = "audio",
    wait = false,
    seen = false;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--wait-for-lock" && !wait) wait = true;
    else if (args[i] === "--profile" && !seen && args[i + 1]) {
      name = args[++i];
      seen = true;
    } else throw Error("Options: --profile audio|agent-2|agent-3 --wait-for-lock");
  }
  return { profile: resourceProfile(name), wait };
}
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
/** The legacy directory becomes a shared registry, not a serial lock, while
 * profiles run. Old runners see EEXIST and wait;new profiles register together.
 * Only our token's entries are removed. Stale/foreign locks fail closed. */
export async function acquireProfileLease(
  name,
  { wait = false, directory = "/tmp", uid = process.getuid(), waitMs = 180000, notice = console.log } = {},
) {
  resourceProfile(name);
  const own = join(directory, `mu-test-${uid}-${name}.lock`),
    legacy = join(directory, `mu-offline-graphics-${uid}.lock`),
    coord = join(directory, `mu-test-${uid}-registry.lock`);
  const marker = join(legacy, "profiles-v1.json"),
    entry = join(legacy, `${name}.json`),
    token = randomUUID(),
    identity = { schema: 1, uid, pid: process.pid, profile: name, token };
  const until = Date.now() + (wait ? waitMs : 0);
  let lastNotice = 0;
  async function retry(attempt, label) {
    while (true) {
      if (await attempt()) return;
      if (Date.now() >= until) throw Error(`Test budget busy: ${label}; no job launched`);
      if (Date.now() - lastNotice >= 30000) {
        notice(`Waiting for ${label}; no test launched`);
        lastNotice = Date.now();
      }
      await pause(100);
    }
  }
  async function coordinate(action) {
    const deadline = Date.now() + 5000;
    while (true) {
      try {
        await mkdir(coord, { mode: 0o700 });
        break;
      } catch (error) {
        if (error.code !== "EEXIST" || Date.now() >= deadline) throw error;
        await pause(20);
      }
    }
    try {
      return await action();
    } finally {
      await rmdir(coord);
    }
  }
  let ownAcquired = false,
    registered = false;
  async function releaseOwn() {
    const stored = JSON.parse(await readFile(join(own, "owner.json"), "utf8"));
    if (stored.token !== token) throw Error("Profile lock ownership changed;preserving lock");
    await unlink(join(own, "owner.json"));
    await rmdir(own);
    ownAcquired = false;
  }
  try {
    await retry(async () => {
      try {
        await mkdir(own, { mode: 0o700 });
        return true;
      } catch (error) {
        if (error.code === "EEXIST") return false;
        throw error;
      }
    }, `profile ${name}`);
    ownAcquired = true;
    await writeFile(join(own, "owner.json"), JSON.stringify(identity), { flag: "wx", mode: 0o600 });
    await retry(
      () =>
        coordinate(async () => {
          try {
            await mkdir(legacy, { mode: 0o700 });
            await writeFile(marker, JSON.stringify({ schema: 1, uid, kind: "mu-test-profiles" }), {
              flag: "wx",
              mode: 0o600,
            });
          } catch (error) {
            if (error.code !== "EEXIST") throw error;
          }
          const info = await lstat(legacy);
          if (!info.isDirectory() || info.uid !== process.getuid()) throw Error("Foreign legacy lock owner/type");
          let record;
          try {
            record = JSON.parse(await readFile(marker, "utf8"));
          } catch (error) {
            if (error.code === "ENOENT") return false;
            throw error;
          }
          if (record.kind !== "mu-test-profiles" || record.schema !== 1 || record.uid !== uid)
            throw Error("Unknown legacy registry;preserving lock");
          await writeFile(entry, JSON.stringify(identity), { flag: "wx", mode: 0o600 });
          registered = true;
          return true;
        }),
      "legacy test budget",
    );
    return {
      profile: name,
      lock: own,
      legacy,
      async release() {
        if (!registered) return;
        await coordinate(async () => {
          const stored = JSON.parse(await readFile(entry, "utf8"));
          if (stored.token !== token) throw Error("Registry lease changed;preserving lock");
          await unlink(entry);
          registered = false;
          if ((await readdir(legacy)).length === 1) {
            await unlink(marker);
            await rmdir(legacy);
          }
        });
        await releaseOwn();
      },
    };
  } catch (error) {
    if (ownAcquired && !registered) await releaseOwn();
    throw error;
  }
}
