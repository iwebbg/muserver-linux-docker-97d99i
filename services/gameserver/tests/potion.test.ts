import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { potionReply, potionRefused } from "../src/potion.ts";
import { readItemDefinitions } from "../src/items/definitions.ts";
import { characterTemplate } from "../../dataserver/src/character-template.ts";
import { readPotionSettings } from "../src/config/potions.ts";
import { source, clientRoot, until, worldFixture } from "./world-fixture.ts";
import type { Hero } from "../src/character-packets.ts";
function inventory() {
  const b = Buffer.alloc(760, 255);
  Buffer.from([196, 0, 2, 0, 0, 0, 0, 128, 17, 29]).copy(b, 120);
  return b;
}
test("potion reply validates exact MP/inventory delta and emits source27-before2A/28 with release flag1", async () => {
  const t = characterTemplate(0)!,
    bytes = inventory(),
    items = await readItemDefinitions("config/items"),
    h = {
      ...t,
      Name: "BlueMage",
      cLevel: 1,
      LevelUpPoint: 0,
      Experience: 0,
      Money: 0,
      PkLevel: 3,
      CtlCode: 0,
      DbVersion: 1,
      MapNumber: 0,
      MapPosX: 182,
      MapPosY: 128,
      MapDir: 3,
      Life: 10,
      Mana: 10,
      Inventory: bytes.toString("hex"),
      MagicList: t.MagicList.toString("hex"),
      Quest: "ff".repeat(50),
    } as Hero;
  bytes[122] = 1;
  const result = { ok: true, fillLife: null, Life: 10, Mana: 60, Inventory: bytes.toString("hex"), revision: 1 },
    reply = potionReply(h, result, 0, 12, 9, items.get(452));
  assert.deepEqual(
    reply.packets.map((p) => p.toString("hex")),
    ["c10827ff003c0009", "c1062a0c0101"],
  );
  const last = potionReply(
    reply.next,
    { ...result, Inventory: "ff".repeat(760), revision: 2 },
    1,
    12,
    9,
    items.get(452),
  );
  assert.deepEqual(
    last.packets.map((p) => p.toString("hex")),
    ["c10827ff003c0009", "c105280c01"],
  );
  assert.equal(potionRefused(10).toString("hex"), "c10726fd000a00");
  for (const edit of [{ Mana: 59 }, { Life: 11 }, { revision: 2 }, { Inventory: h.Inventory }, { ok: false }])
    assert.throws(() => potionReply(h, { ...result, ...edit }, 0, 12, 9, items.get(452)));
  assert.throws(() => potionReply(h, result, 0, 12, 9, items.get(453)));
});
test(
  "real encrypted native potion requests survive a lost commit reply, clear the item latch and reconnect durably",
  { timeout: 30000 },
  async () => {
    const f = await worldFixture({
        dropFirstPotionReply: true,
        gameOptions: { potions: readPotionSettings({ MU_POTION_HEAL_DELAY_MS: "0", MU_POTION_MANA_DELAY_MS: "0" }) },
      }),
      clients: any[] = [];
    try {
      const { NativeSession } = await source("/apps/desktop/session.ts"),
        { readBundledLoginProfile } = await source("/apps/desktop/bundled-login-profile.ts"),
        profile = await readBundledLoginProfile(clientRoot);
      async function connect(create = false) {
        const c = new NativeSession(
          { host: "127.0.0.1", port: f.csPort },
          profile,
          () => {},
          (s: string) => Buffer.from(s, "ascii"),
        );
        clients.push(c);
        await c.refresh();
        await c.chooseServer(0);
        await until(() => c.snapshot().phase === "login", "login missing");
        c.login("Audio", "TestPass");
        await until(() => c.snapshot().phase === "characters", "roster missing");
        if (create) {
          c.createCharacter("BlueMage", 0);
          await until(() => c.snapshot().characters.length === 1, "create missing");
          const bytes = inventory();
          Buffer.from([192, 1, 1, 0, 0, 0, 0, 128, 3, 7]).copy(bytes, 130);
          await f.db("Character").where("Name", "BlueMage").update({ Life: 10, Mana: 10, Inventory: bytes });
        }
        c.chooseCharacter(0);
        await until(
          () => c.snapshot().phase === "selected" && c.snapshot().inventory?.length === (create ? 2 : 1),
          "entry missing",
        );
        return c;
      }
      const c = await connect(true),
        packets: Buffer[] = [],
        receive = c.receive.bind(c),
        row = () => f.db("Character").where("Name", "BlueMage").first(),
        serials = await f.db.withSchema("mu_runtime").table("item_serials").orderBy("serial");
      c.receive = (p: Uint8Array, s: number | null) => {
        if ([0x26, 0x27, 0x2a, 0x28].includes(p[2]!)) {
          assert.equal(s, null);
          packets.push(Buffer.from(p));
        }
        receive(p, s);
      };
      c.useInventoryPotion(12);
      await until(() => c.snapshot().itemUse?.pending === false, "partial potion missing");
      assert.equal(c.snapshot().itemUse.result, "updated");
      assert.equal(c.snapshot().entry.mana, 60);
      assert.equal(c.snapshot().entry.life, 10);
      assert.equal(c.snapshot().inventory.find((i: any) => i.slot === 12).durability, 1);
      assert.deepEqual(
        packets.map((p) => p.toString("hex")),
        ["c10827ff003c0009", "c1062a0c0101"],
      );
      assert.equal(f.potionAttempts.length, 2);
      assert.deepEqual(f.potionAttempts[0], f.potionAttempts[1]);
      const first = await row();
      assert.equal(first.Mana, 60);
      assert.equal(first.Inventory[128], 17);
      assert.equal(first.Inventory[129], 29);
      // An option-bearing HP potion refuses without changing MP or quantity.
      packets.length = 0;
      c.useInventoryPotion(13);
      await until(() => c.snapshot().itemUse?.pending === false, "refusal missing");
      assert.equal(c.snapshot().itemUse.result, "refused");
      assert.deepEqual(
        packets.map((p) => p.toString("hex")),
        ["c10726fd000a00"],
      );
      assert.deepEqual(await row(), first);
      packets.length = 0;
      c.useInventoryPotion(12);
      await until(() => c.snapshot().itemUse?.pending === false, "last potion missing");
      assert.equal(c.snapshot().itemUse.result, "removed");
      assert.equal(c.snapshot().inventory.length, 1);
      assert.deepEqual(
        packets.map((p) => p.toString("hex")),
        ["c10827ff003c0009", "c105280c01"],
      );
      const after = await row();
      assert.equal(after.Mana, 60);
      assert.equal(after.Life, 10);
      assert.ok(after.Inventory.subarray(120, 130).every((n: number) => n === 255));
      assert.deepEqual(await f.db.withSchema("mu_runtime").table("item_serials").orderBy("serial"), serials);
      c.disconnect();
      await until(
        async () => !(await f.db.withSchema("mu_runtime").table("session_leases").where("account_id", "Audio").first()),
        "lease remains",
      );
      const again = await connect();
      assert.equal(again.snapshot().entry.mana, 60);
    } finally {
      clients.forEach((c) => c.disconnect());
      await f.close();
    }
  },
);
