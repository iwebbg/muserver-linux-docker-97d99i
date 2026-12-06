import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { World } from "../src/world.ts";
import { readSimulationSettings } from "../src/config/simulation.ts";
import { parseEventSchedule, readEventSchedule, readEventSettings } from "../src/config/events.ts";
import { EventManager, rowMatches } from "../src/event-manager.ts";
import { worldFixture, source, clientRoot, until } from "./world-fixture.ts";
const row = (change: object = {}) => ({
  event: 0,
  dayOfMonth: null,
  dayOfWeek: null,
  month: null,
  year: null,
  hour: 21,
  minute: 0,
  ...change,
});
const manager = (rows: object[], env: Record<string, string> = {}) =>
  new EventManager(readEventSettings({ MU_EVENT_MANAGER_ENABLED: "1", ...env }, parseEventSchedule({ events: rows })));
test("the shipped schedule is the DarksTeam EventManager.dat and rows are validated", async () => {
  const shipped = await readEventSchedule("config/events");
  assert.equal(shipped.length, 7);
  assert.deepEqual(shipped[1], row({ dayOfWeek: 7, hour: 19 }));
  for (const bad of [
    {},
    { events: [row({ event: 5 })] },
    { events: [row({ dayOfWeek: 8 })] },
    { events: [row({ hour: 25 })] },
  ])
    assert.throws(() => parseEventSchedule(bad), /event schedule/i);
  assert.equal(readEventSettings({}).managerEnabled, false, "off by default");
  for (const bad of [
    { MU_HAPPY_HOUR_DURATION: "0" },
    { MU_PARTY_BONUS_EXP_PERCENT: "x" },
    { MU_EVENT_MANAGER_ENABLED: "2" },
  ])
    assert.throws(() => readEventSettings(bad), /Invalid/);
});
test("a row matches the local clock field by field (week day 1 = Monday .. 7 = Sunday)", () => {
  const sunday = new Date(2026, 11, 6, 19, 0, 30); // 2026-12-06 is a Sunday
  assert.ok(rowMatches(row({ dayOfWeek: 7, hour: 19 }), sunday));
  assert.ok(!rowMatches(row({ dayOfWeek: 1, hour: 19 }), sunday));
  assert.ok(rowMatches(row({ dayOfMonth: 6, month: 12, year: 2026, hour: 19 }), sunday));
  assert.ok(!rowMatches(row({ month: 11, hour: 19 }), sunday));
  assert.ok(!rowMatches(row({ hour: 19, minute: 1 }), sunday));
});
test("Happy Hour starts once per scheduled minute, adds its bonuses and ends after the duration", () => {
  const m = manager([row()], {
      MU_HAPPY_HOUR_DURATION: "5",
      MU_HAPPY_HOUR_BONUS_EXP: "300",
      MU_HAPPY_HOUR_BONUS_DROP: "7",
    }),
    start = new Date(2026, 5, 1, 21, 0, 0);
  assert.deepEqual([m.expBonus, m.dropBonus], [0, 0]);
  assert.deepEqual(m.tick(new Date(2026, 5, 1, 20, 59, 59)), []);
  assert.deepEqual(m.tick(start), [{ kind: "happyHour", phase: "start" }]);
  assert.deepEqual([m.expBonus, m.dropBonus], [300, 7]);
  assert.deepEqual(m.tick(new Date(start.getTime() + 30000)), [], "the same minute does not restart it");
  assert.deepEqual(m.tick(new Date(start.getTime() + 299000)), []);
  assert.deepEqual(m.tick(new Date(start.getTime() + 300000)), [{ kind: "happyHour", phase: "end" }]);
  assert.deepEqual([m.expBonus, m.dropBonus], [0, 0]);
});
test("a disabled manager or event never starts", () => {
  const start = new Date(2026, 5, 1, 21, 0, 0);
  assert.deepEqual(new EventManager(readEventSettings({}, parseEventSchedule({ events: [row()] }))).tick(start), []);
  assert.deepEqual(manager([row()], { MU_HAPPY_HOUR_ENABLED: "0" }).tick(start), []);
  assert.deepEqual(
    manager([row({ event: 3 })]).tick(start),
    [],
    "Sky Event, Lucky Jewels and Lucky Mixes are not implemented",
  );
});
test("Happy Hour is announced to every player with MSG297/298 and ended with MSG299", { timeout: 40000 }, async () => {
  const terrain = new Map([0].map((map) => [map, Buffer.alloc(65536)])),
    world = new World(terrain, undefined, undefined, readSimulationSettings({ MU_MONSTER_AI_ENABLED: "0" }));
  world.events = manager([row(), row({ event: 1 })], {
    MU_HAPPY_HOUR_DURATION: "1",
    MU_HAPPY_HOUR_BONUS_EXP: "300",
    MU_HAPPY_HOUR_BONUS_DROP: "7",
    MU_PARTY_BONUS_DURATION: "1",
    MU_PARTY_BONUS_EXP_PERCENT: "15",
  });
  let now = new Date(2026, 5, 1, 21, 0, 0);
  const f = await worldFixture({ world, gameOptions: { eventClock: () => now } }),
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
    client.createCharacter("HappyHero", 0);
    await until(() => client.snapshot().characters.length === 1, "create ready");
    client.chooseCharacter(0);
    await until(() => client.snapshot().phase === "selected", "entry ready");
    const texts = () =>
      packets
        .filter((p) => p[0] === 0xc1 && p[2] === 0x0d)
        .map((p) => Buffer.from(decodeSystemNotice(p)!.textBytes).toString("ascii"));
    await until(() => texts().includes("Happy Hour Event has started!"), "start notice");
    assert.ok(texts().includes("Experience has been changed to 700x, Drop to 77%."), "base 400 + 300, drop 70 + 7");
    await until(() => texts().includes("Party bonus experience is increased with 15x"), "party notice");
    assert.ok(texts().includes("Party Bonus Event has started!"));
    now = new Date(2026, 5, 1, 21, 2, 0);
    await until(() => texts().includes("Happy Hour has ended"), "end notice");
    await until(() => texts().includes("Party Bonus Event has ended"), "party end notice");
    assert.equal(world.events.expBonus, 0);
    assert.equal(world.events.partyBonus, 0);
  } finally {
    for (const c of clients) c.disconnect?.();
    await f.close();
  }
});
test("Party Bonus adds its percent to the experience rate only while it runs", () => {
  const m = manager([row({ event: 1, hour: 12 })], { MU_PARTY_BONUS_DURATION: "2", MU_PARTY_BONUS_EXP_PERCENT: "25" }),
    start = new Date(2026, 5, 1, 12, 0, 0);
  assert.equal(m.partyBonus, 0);
  assert.deepEqual(m.tick(start), [{ kind: "partyBonus", phase: "start" }]);
  assert.deepEqual([m.partyBonus, m.expBonus, m.dropBonus], [25, 0, 0]);
  assert.deepEqual(m.tick(new Date(start.getTime() + 120000)), [{ kind: "partyBonus", phase: "end" }]);
  assert.equal(m.partyBonus, 0);
});
