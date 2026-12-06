import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { World } from "../src/world.ts";
import { readSimulationSettings } from "../src/config/simulation.ts";
import { afkCheck, parseAfkSafeZones, readAfkSafeZones, readAntiAfkSettings } from "../src/config/anti-afk.ts";
import { worldFixture, source, clientRoot, until } from "./world-fixture.ts";
test("AFK settings, safe zones and the warning counter", async () => {
  const shipped = await readAfkSafeZones("../../config/commands").catch(() => readAfkSafeZones("config/commands"));
  assert.equal(shipped.length, 12);
  assert.equal(readAntiAfkSettings({}).enabled, false, "disabled by default");
  const zones = parseAfkSafeZones({ zones: [{ map: 0, x1: 10, y1: 10, x2: 20, y2: 20 }] }),
    settings = readAntiAfkSettings(
      { MU_ANTI_AFK_ENABLED: "1", MU_ANTI_AFK_MAX_WARNINGS: "2", MU_ANTI_AFK_APPLY_TO_VIPS: "0" },
      zones,
    ),
    state = { warnings: 0 },
    idle = { active: false, vip: false, map: 0, x: 50, y: 50 };
  assert.deepEqual(afkCheck(settings, state, idle), { kind: "warn", count: 1 });
  assert.deepEqual(afkCheck(settings, state, { ...idle, active: true }), { kind: "ok" });
  assert.equal(state.warnings, 0, "input clears the warnings");
  afkCheck(settings, state, idle);
  assert.deepEqual(afkCheck(settings, state, idle), { kind: "punish", count: 2 });
  assert.equal(state.warnings, 0);
  assert.deepEqual(afkCheck(settings, state, { ...idle, x: 15, y: 15 }), { kind: "ok" }, "safe zone");
  assert.deepEqual(afkCheck(settings, state, { ...idle, vip: true }), { kind: "ok" }, "VIP ignored");
  assert.deepEqual(afkCheck({ ...settings, enabled: false }, state, idle), { kind: "ok" });
  for (const bad of [
    { MU_ANTI_AFK_ACTION: "2" },
    { MU_ANTI_AFK_MAX_WARNINGS: "0" },
    { MU_ANTI_AFK_CHECK_MINUTES: "x" },
  ])
    assert.throws(() => readAntiAfkSettings(bad), /Invalid/);
  for (const bad of [
    {},
    { zones: [{ map: 0, x1: 5, y1: 0, x2: 4, y2: 0 }] },
    { zones: [{ map: 300, x1: 0, y1: 0, x2: 1, y2: 1 }] },
  ])
    assert.throws(() => parseAfkSafeZones(bad), /AFK/);
});
test("an idle player is warned, then warped to town; input resets the count", { timeout: 40000 }, async () => {
  const terrain = new Map([0].map((map) => [map, Buffer.alloc(65536)])),
    world = new World(terrain, undefined, undefined, readSimulationSettings({ MU_MONSTER_AI_ENABLED: "0" })),
    f = await worldFixture({
      world,
      gameOptions: {
        antiAfk: readAntiAfkSettings({ MU_ANTI_AFK_ENABLED: "1", MU_ANTI_AFK_MAX_WARNINGS: "2" }, []),
        afkIntervalMs: 400,
      },
    }),
    clients: any[] = [];
  try {
    const { NativeSession } = await source("/apps/desktop/session.ts"),
      { readBundledLoginProfile } = await source("/apps/desktop/bundled-login-profile.ts"),
      { decodeSystemNotice } = await source("/packages/protocol/src/system-notice.ts"),
      profile = await readBundledLoginProfile(clientRoot),
      packets: Buffer[] = [],
      client = new NativeSession(
        { host: "127.0.0.1", port: f.csPort },
        profile,
        () => {},
        (n: string) => Buffer.from(n, "ascii"),
        undefined,
        undefined,
        terrain.get(0),
      ),
      receive = client.receive.bind(client);
    clients.push(client);
    client.receive = (packet: Uint8Array, sequence: number | null) => {
      packets.push(Buffer.from(packet));
      receive(packet, sequence);
    };
    await client.refresh();
    await client.chooseServer(0);
    await until(() => client.snapshot().phase === "login", "login ready");
    client.login("Audio", "TestPass");
    await until(() => client.snapshot().phase === "characters", "roster ready");
    client.createCharacter("AfkHero", 0);
    await until(() => client.snapshot().characters.length === 1, "create ready");
    client.chooseCharacter(0);
    await until(() => client.snapshot().phase === "selected", "entry ready");
    const texts = () =>
      packets
        .filter((p) => p[0] === 0xc1 && p[2] === 0x0d)
        .map((p) => Buffer.from(decodeSystemNotice(p)!.textBytes).toString("ascii"))
        .filter((t) => /afk/i.test(t));
    await until(() => texts().some((t) => t.includes("warping to town")), "warp message");
    const seen = texts();
    assert.ok(seen[0]!.startsWith("Warning! Afk is not allowed here!"));
    assert.ok(seen.includes("You have received 1 of 2 afk warnings."));
    assert.ok(seen.includes("You have received 2 of 2 afk warnings, warping to town..."));
    const hero = [...world.actors.values()].find((a) => a.hero.Name === "AfkHero")!.hero;
    assert.ok(hero.MapPosX >= 130 && hero.MapPosX <= 151 && hero.MapPosY >= 116 && hero.MapPosY <= 137);
  } finally {
    for (const c of clients) c.disconnect?.();
    await f.close();
  }
});
