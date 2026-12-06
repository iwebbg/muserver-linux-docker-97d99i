import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { readPotionSettings } from "../src/config/potions.ts";
import { potionLife, potionMana } from "../src/potion.ts";
import { potionLife as dataLife, potionMana as dataMana } from "../../dataserver/src/items/potion.ts";
import { readPotionSettings as readDataPotionSettings } from "../../dataserver/src/config/potions.ts";
import { worldFixture, source, clientRoot, until } from "./world-fixture.ts";
test("potion percents and delays are validated, default to the 97d source and change both services' doses", () => {
  const d = readPotionSettings({});
  assert.deepEqual([d.life, d.mana, d.healDelayMs, d.manaDelayMs], [[15, 30, 40, 50], [20, 30, 40], 150, 150]);
  assert.deepEqual(readDataPotionSettings({}), d, "both services read the same defaults");
  const dt = readPotionSettings({
    MU_POTION_APPLE_PERCENT: "10",
    MU_POTION_SMALL_LIFE_PERCENT: "20",
    MU_POTION_MEDIUM_LIFE_PERCENT: "30",
    MU_POTION_LARGE_LIFE_PERCENT: "40",
  });
  for (const [definition, percent] of [
    [448, 10],
    [449, 20],
    [450, 30],
    [451, 40],
  ] as const) {
    const expected = potionLife(
      1000,
      10,
      definition,
      0,
      [percent, percent, percent, percent, percent].slice(0, 4).fill(percent) as never,
    );
    assert.equal(potionLife(1000, 10, definition, 0, dt.life), expected, "the table position picks the percent");
    assert.equal(dataLife(1000, 10, definition, 0, dt.life), expected, "the DataServer agrees");
  }
  assert.equal(potionLife(1000, 10, 448, 0, [10, 20, 30, 40]), 100);
  assert.equal(potionLife(1000, 10, 448, 0), 150, "source default");
  assert.equal(potionMana(0, 1000, 10, 452, 0, [50, 30, 40]), 500);
  assert.equal(dataMana(0, 1000, 10, 452, 0, [50, 30, 40]), 500);
  for (const [name, value] of [
    ["MU_POTION_APPLE_PERCENT", "101"],
    ["MU_POTION_SMALL_MANA_PERCENT", "x"],
    ["MU_POTION_HEAL_DELAY_MS", "60001"],
    ["MU_POTION_MANA_DELAY_MS", "-1"],
  ])
    assert.throws(() => readPotionSettings({ [name!]: value }), new RegExp(name!));
});
test(
  "a second mana potion inside the usage delay is refused with the remaining time and nothing is consumed",
  { timeout: 40000 },
  async () => {
    const f = await worldFixture({
        gameOptions: { potions: readPotionSettings({ MU_POTION_MANA_DELAY_MS: "60000" }) },
      }),
      clients: any[] = [];
    try {
      const { NativeSession } = await source("/apps/desktop/session.ts"),
        { readBundledLoginProfile } = await source("/apps/desktop/bundled-login-profile.ts"),
        { decodeSystemNotice } = await source("/packages/protocol/src/system-notice.ts"),
        profile = await readBundledLoginProfile(clientRoot),
        packets: Buffer[] = [],
        c = new NativeSession(
          { host: "127.0.0.1", port: f.csPort },
          profile,
          () => {},
          (s: string) => Buffer.from(s, "ascii"),
        ),
        receive = c.receive.bind(c);
      clients.push(c);
      c.receive = (p: Uint8Array, s: number | null) => {
        packets.push(Buffer.from(p));
        receive(p, s);
      };
      await c.refresh();
      await c.chooseServer(0);
      await until(() => c.snapshot().phase === "login", "login missing");
      c.login("Audio", "TestPass");
      await until(() => c.snapshot().phase === "characters", "roster missing");
      c.createCharacter("DelayMage", 0);
      await until(() => c.snapshot().characters.length === 1, "create missing");
      const bytes = Buffer.alloc(760, 255);
      Buffer.from([196, 0, 3, 0, 0, 0, 0, 128, 17, 29]).copy(bytes, 120);
      await f.db("Character").where("Name", "DelayMage").update({ Life: 10, Mana: 10, Inventory: bytes });
      c.chooseCharacter(0);
      await until(() => c.snapshot().phase === "selected" && c.snapshot().inventory?.length === 1, "entry missing");
      const row = () => f.db("Character").where("Name", "DelayMage").first();
      c.useInventoryPotion(12);
      await until(() => c.snapshot().itemUse?.pending === false, "first potion missing");
      assert.equal(c.snapshot().itemUse.result, "updated");
      const afterFirst = await row();
      packets.length = 0;
      c.useInventoryPotion(12);
      await until(() => c.snapshot().itemUse?.pending === false, "second potion missing");
      assert.equal(c.snapshot().itemUse.result, "refused");
      const texts = packets
        .filter((p) => p[0] === 0xc1 && p[2] === 0x0d)
        .map((p) => Buffer.from(decodeSystemNotice(p)!.textBytes).toString("ascii"));
      assert.equal(texts.length, 1);
      assert.match(texts[0]!, /^You can use mana potions again in \d+ms\.?$|^You can use mana potions again in \d+ms$/);
      assert.deepEqual(await row(), afterFirst, "a refused potion changes nothing");
    } finally {
      for (const c of clients) c.disconnect?.();
      await f.close();
    }
  },
);
