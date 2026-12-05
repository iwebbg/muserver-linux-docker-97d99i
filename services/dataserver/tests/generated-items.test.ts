import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { readItemCatalog, type ShopItem } from "../src/items/catalog.ts";
import { generatedItem as gameGeneratedItem } from "../../gameserver/src/items/generated.ts";
import { generatedItem } from "../src/items/generated.ts";
import { dropGroundItem, pickupGroundItem } from "../src/items/ground.ts";
import { randomUUID } from "node:crypto";
import { auditItemLocations } from "../src/items/audit.ts";
import { World } from "../../gameserver/src/world.ts";
import { readItemDefinitions } from "../../gameserver/src/items/definitions.ts";
import { source, clientRoot, until, worldFixture } from "../../gameserver/tests/world-fixture.ts";
import { buildCombatReference } from "../../gameserver/tests/combat-reference.ts";
const catalog = await readItemCatalog("");
function request(definition: number, patch: Partial<ShopItem> = {}): ShopItem {
  return { definition, level: 0, durability: 0, skill: 0, luck: 0, option: 0, excellent: 0, ...patch };
}
test(
  "generated item10 matches actual serial sender and Convert across all326 definitions and zero/nonzero durability",
  { timeout: 30000 },
  async () => {
    const temp = await mkdtemp(join(tmpdir(), "mu-generated-reference-"));
    try {
      const { binary, attributeFields } = await buildCombatReference(temp, "item"),
        // Synthetic weapon MagicDurability also checks OpenItemScript's addition.
        definitions = [...catalog.definitions.values()].map((d) => (d.id === 1 ? { ...d, magicDurability: 7 } : d)),
        attributes = definitions.map((d) => {
          const p: Record<string, number> = {
            Durability: d.durability + (d.group <= 5 ? d.magicDurability : 0),
            Serial: Number(d.serial),
            OptionFlag: Number(d.option),
            TwoHand: Number(d.twoHanded),
            Value: d.value,
            AttackSpeed: d.speed,
            DamageMin: d.damageMin,
            DamageMax: d.damageMax,
            SuccessfulBlocking: d.blocking,
            Defense: d.defense,
            MagicDefense: d.magicDefense,
            WalkSpeed: d.walkSpeed,
            Level: d.level,
            RequireStrength: d.strength,
            RequireDexterity: d.agility,
            RequireEnergy: d.energy,
            RequireLevel: d.requiredLevel,
          };
          return [
            d.id,
            ...attributeFields.map((f) => p[f] ?? 0),
            ...Array.from({ length: 4 }, (_, i) => d.classes[i] ?? 0),
            ...Array.from({ length: 4 }, (_, i) => d.resistances[i] ?? 0),
          ].join(" ");
        }),
        cases = definitions
          .filter((d) => ![255, 463].includes(d.id))
          .flatMap((d) =>
            Array.from({ length: 32 }, (_, n) => ({
              d,
              q: request(d.id, {
                level: n % 16,
                durability: n < 16 ? 0 : 173,
                skill: n % 2,
                luck: (n >> 1) & 1,
                option: n % 8,
                excellent: [0, 1, 2, 4, 8, 16, 32, 63][n % 8]!,
              }),
            })),
          ),
        input =
          [
            attributes.length,
            ...attributes,
            cases.length,
            ...cases.map(({ q }) =>
              [q.definition, q.level, q.durability, q.skill, q.luck, q.option, q.excellent].join(" "),
            ),
          ].join("\n") + "\n",
        run = spawnSync(binary, [], { input, encoding: "utf8", timeout: 15000, maxBuffer: 8 * 1024 * 1024 });
      assert.equal(run.status, 0, run.stderr || String(run.error));
      const lines = run.stdout.trim().split("\n");
      assert.equal(cases.length, 10400);
      assert.equal(lines.length, cases.length);
      for (const [at, { d, q }] of cases.entries()) {
        const serial = d.serial ? 0x12345678 : 0,
          b = generatedItem(d, q, serial),
          [level, durability, skill, luck, option, excellent] = lines[at]!.split(" ").map(Number),
          expected = Buffer.from([
            d.id & 255,
            (level! << 3) | (skill! << 7) | (luck! << 2) | (option! & 3),
            durability!,
            0,
            0,
            0,
            0,
            (d.id >= 256 ? 128 : 0) | (option! > 3 ? 64 : 0) | excellent!,
            0,
            0,
          ]);
        expected.writeUInt32BE(serial, 3);
        assert.deepEqual(b, expected, JSON.stringify(q));
        assert.deepEqual(gameGeneratedItem(d, q, serial), expected, JSON.stringify(q));
      }
    } finally {
      await rm(temp, { recursive: true, force: true });
    }
  },
);
test("generated codec refuses invalid fields/serials and preserves raw excellent dur0 semantics", () => {
  const d = catalog.definitions.get(1)!;
  for (const patch of [
    { level: 16 },
    { durability: -1 },
    { skill: 2 },
    { luck: 0.5 },
    { option: 8 },
    { excellent: 64 },
    { definition: 2 },
  ])
    assert.throws(() => generatedItem(d, request(1, patch), 1));
  for (const serial of [0, -1, 0xffffffff, 1.5, NaN]) assert.throws(() => generatedItem(d, request(1), serial));
  const noExcellent = { ...d, option: false };
  assert.equal(generatedItem(noExcellent, request(1, { excellent: 1 }), 1)[2], d.durability + d.magicDurability + 15);
  assert.equal(generatedItem(noExcellent, request(1, { excellent: 1 }), 1)[7], 0);
  const nonserial = { ...d, serial: false };
  assert.throws(() => generatedItem(nonserial, request(1), 1));
  assert.equal(generatedItem(nonserial, request(1), 0)[2], 0);
});
test("pickup accepts generated valuables/+5/excellent without weakening manual drop or losing opaque bytes", () => {
  for (const id of [1, 399, 416, 419, 459, 461, 462, 464, 469]) {
    const d = catalog.definitions.get(id)!,
      item = generatedItem(
        d,
        request(id, { level: id === 1 ? 5 : 0, excellent: id === 1 ? 63 : 0 }),
        d.serial ? 7654321 : 0,
      );
    item[8] = 17;
    item[9] = 29;
    const picked = pickupGroundItem(Buffer.alloc(760, 255), catalog, item),
      bag = Buffer.from(picked.Inventory, "hex");
    assert.equal(picked.slot, 12);
    assert.deepEqual(bag.subarray(120, 130), item);
    if (id !== 469) assert.throws(() => dropGroundItem(bag, catalog, 12), /unsupported_ground_item/);
    if (d.serial) assert.throws(() => pickupGroundItem(bag, catalog, item), /duplicate_serial/);
  }
  for (const id of [389, 435, 471, 472, 473, 474]) {
    const d = catalog.definitions.get(id)!;
    assert.throws(() =>
      pickupGroundItem(Buffer.alloc(760, 255), catalog, generatedItem(d, request(id), d.serial ? 1 : 0)),
    );
  }
  for (const item of [Buffer.alloc(10, 255), Buffer.alloc(9), Buffer.from("cf000000000000800000", "hex")])
    assert.throws(() => pickupGroundItem(Buffer.alloc(760, 255), catalog, item));
});

test(
  "generated valuable pickup commits before native encrypted22, retries one UUID and survives reentry with its serial/tail",
  { timeout: 30000 },
  async () => {
    const items = await readItemDefinitions("config/items"),
      fresh = () => new World(new Map([[0, Buffer.alloc(65536)]]), () => 0, undefined, undefined, undefined, items),
      f = await worldFixture({ world: fresh(), dropFirstGroundReply: "pickup" }),
      clients: any[] = [];
    try {
      // Fixture insertion is deliberate: this tests pickup, not a live monster producer.
      const expected = [1, 461, 399].map((id, slot) => {
        const d = catalog.definitions.get(id)!,
          item = generatedItem(
            d,
            request(id, { level: id === 1 ? 5 : 0, excellent: id === 1 ? 63 : 0 }),
            d.serial ? 700001 + slot : 0,
          );
        item[8] = 17;
        item[9] = 29;
        return item;
      });
      for (const [slot, item] of expected.entries())
        await f.db
          .withSchema("mu_runtime")
          .table("ground_items")
          .insert({
            ground_id: randomUUID(),
            map_id: 0,
            slot,
            x: 182,
            y: 128,
            item,
            created_account: "Audio",
            owner_account: null,
            owner_name: null,
            loot_until: new Date(),
            expires_at: new Date(Date.now() + 120000),
          });
      await f.restartGame(fresh());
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
          c.createCharacter("PickRare", 0);
          await until(() => c.snapshot().characters.length === 1, "create missing");
        }
        c.chooseCharacter(0);
        await until(() => c.snapshot().phase === "selected" && c.snapshot().inventory !== null, "entry missing");
        return c;
      }
      const c = await connect(true),
        packets: { p: Buffer; s: number | null }[] = [],
        recv = c.receive.bind(c);
      c.receive = (p: Uint8Array, s: number | null) => {
        packets.push({ p: Buffer.from(p), s });
        recv(p, s);
      };
      await until(() => c.snapshot().groundItems.length === expected.length, "ground missing");
      for (const [slot, item] of expected.entries()) {
        packets.length = 0;
        c.pickupItem(slot);
        await until(
          () =>
            c.snapshot().itemPickup?.pending === false &&
            c.snapshot().groundItems.length === expected.length - slot - 1,
          "pickup missing",
        );
        assert.notEqual(c.snapshot().itemPickup.result, "refused");
        const response = packets.find(({ p }) => p[2] === 0x22)!;
        assert.equal(typeof response.s, "number");
        assert.deepEqual(response.p.subarray(4), Buffer.from([item[0]!, item[1]!, item[2]!, item[7]!]));
        assert.ok(packets.indexOf(response) < packets.findIndex(({ p }) => p[0] === 0xc2 && p[3] === 0x21));
        const row = await f.db("Character").where("Name", "PickRare").first();
        assert.deepEqual(row.Inventory.subarray(response.p[3]! * 10, response.p[3]! * 10 + 10), item);
        assert.equal((await auditItemLocations(f.db)).ok, true);
      }
      assert.deepEqual(f.groundTransferAttempts[0], f.groundTransferAttempts[1]);
      const before = await f.db("Character").where("Name", "PickRare").first(),
        reservations = await f.db.withSchema("mu_runtime").table("item_serials").orderBy("serial");
      await f.restartGame(fresh());
      await connect();
      const after = await f.db("Character").where("Name", "PickRare").first();
      assert.deepEqual(after.Inventory, before.Inventory);
      assert.deepEqual(await f.db.withSchema("mu_runtime").table("item_serials").orderBy("serial"), reservations);
      assert.equal((await f.db.withSchema("mu_runtime").table("ground_items")).length, 0);
      assert.equal((await auditItemLocations(f.db)).ok, true);
    } finally {
      clients.forEach((c) => c.disconnect());
      await f.close();
    }
  },
);
