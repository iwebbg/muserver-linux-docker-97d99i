import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { World } from "../src/world.ts";
import { readSimulationSettings } from "../src/config/simulation.ts";
import { newsRotation, parseNews, readNews } from "../src/config/news.ts";
import { worldFixture, source, clientRoot, until } from "./world-fixture.ts";
test("news tables are validated and rotate by section", async () => {
  const shipped = await readNews();
  assert.equal(shipped.enabled, false, "disabled by default");
  const news = parseNews({
    enabled: 1,
    repeatMinutes: 5,
    sections: [{ lines: ["A1", "A2"] }, { lines: [] }, { lines: ["B1"] }],
  });
  assert.ok(news.enabled);
  const next = newsRotation(news);
  assert.deepEqual([next(), next(), next()], [["A1", "A2"], ["B1"], ["A1", "A2"]]);
  assert.equal(parseNews({ enabled: 1, repeatMinutes: 5, sections: [] }).enabled, false, "nothing to show");
  for (const bad of [
    { enabled: 2, repeatMinutes: 5, sections: [] },
    { enabled: 1, repeatMinutes: 0, sections: [] },
    { enabled: 1, repeatMinutes: 5, sections: [{ lines: ["badé"] }] },
    { enabled: 1, repeatMinutes: 5, sections: [{ lines: [""] }] },
    { enabled: 1, repeatMinutes: 5, sections: [{ lines: "x" }] },
    { enabled: 1, repeatMinutes: 5 },
  ])
    assert.throws(() => parseNews(bad), /news/i);
});
test("the news rotation reaches every connected player", { timeout: 40000 }, async () => {
  const terrain = new Map([0].map((map) => [map, Buffer.alloc(65536)])),
    world = new World(terrain, undefined, undefined, readSimulationSettings({ MU_MONSTER_AI_ENABLED: "0" })),
    f = await worldFixture({
      world,
      gameOptions: {
        news: parseNews({
          enabled: 1,
          repeatMinutes: 1,
          sections: [{ lines: ["News A1", "News A2"] }, { lines: ["News B1"] }],
        }),
        newsIntervalMs: 250,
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
    client.createCharacter("NewsHero", 0);
    await until(() => client.snapshot().characters.length === 1, "create ready");
    client.chooseCharacter(0);
    await until(() => client.snapshot().phase === "selected", "entry ready");
    const texts = () =>
      packets
        .filter((p) => p[0] === 0xc1 && p[2] === 0x0d)
        .map((p) => Buffer.from(decodeSystemNotice(p)!.textBytes).toString("ascii"));
    // the rotation runs from server start, so the first line seen depends on the entry moment
    const news = () => {
      const all = texts().filter((t) => t.startsWith("News")),
        from = all.indexOf("News A1");
      return from < 0 ? [] : all.slice(from);
    };
    await until(() => news().length >= 5, "two rotations");
    assert.deepEqual(news().slice(0, 5), ["News A1", "News A2", "News B1", "News A1", "News A2"]);
  } finally {
    for (const c of clients) c.disconnect?.();
    await f.close();
  }
});
