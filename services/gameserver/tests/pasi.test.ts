import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { merchantsFromSpawns, parseMerchants, merchantPacket } from "../src/merchants.ts";
import { shopStock } from "../../dataserver/src/items/commerce.ts";
import { equipmentPrice } from "../../dataserver/src/items/equipment-price.ts";
import { readItemCatalog } from "../../dataserver/src/items/catalog.ts";
import { World } from "../src/world.ts";
import { readSkillDefinitions } from "../src/skills/definitions.ts";
import { readItemDefinitions } from "../src/items/definitions.ts";
import { readMonsterResources, type Monster } from "../src/monsters.ts";
import { readSimulationSettings } from "../src/config/simulation.ts";
import { worldFixture, source, clientRoot, until } from "./world-fixture.ts";
import { auditItemLocations } from "../../dataserver/src/items/audit.ts";
const items = await readItemDefinitions("config/items"),
  skills = await readSkillDefinitions(),
  resources = await readMonsterResources("config/monsters");
function fixture(hp = 5000) {
  const terrain = Buffer.alloc(65536),
    world = new World(
      new Map([[0, terrain]]),
      () => 0,
      undefined,
      readSimulationSettings({ MU_MONSTER_AI_ENABLED: "0" }),
      undefined,
      items,
      undefined,
      () => 0,
      undefined,
      undefined,
      undefined,
      skills,
    ),
    monster: Monster = {
      id: 512,
      definition: 0,
      attributes: {
        ...resources.definitions.get(0)!,
        level: 30,
        defense: 0,
        blocking: 0,
        magicDefense: 1000000,
        moveRange: 0,
        regenTime: 60,
      },
      spawn: { section: 0, definition: 0, map: 0, distance: 0, x: 119, y: 113, direction: 0 },
      map: 0,
      x: 119,
      y: 113,
      direction: 0,
      life: hp,
      maxLife: hp,
    };
  for (const npc of merchantsFromSpawns(resources.spawns)) world.merchants.set(npc.id, npc);
  world.monsters.set(512, monster);
  return { world, monster, terrain };
}

test("Pasi source class/shop/map binding and exact native viewport survive operator relocation", async () => {
  const npcs = parseMerchants("0\n254 0 0 118 113 3\n254 3 0 118 113 3\nend"),
    { decodeViewportCreatures } = await source("/packages/protocol/src/viewport.ts"),
    { ordinaryNpcShop } = await source("/packages/game/src/npc-shop.ts");
  assert.deepEqual(npcs, [{ id: 1, definition: 254, map: 0, x: 118, y: 113, direction: 3, shop: 2 }]);
  assert.equal(ordinaryNpcShop(254), 2);
  assert.equal(merchantPacket(npcs).toString("hex"), "c2001113018001fe000000767176713000");
  assert.equal(decodeViewportCreatures(merchantPacket(npcs))[0].definition, 254);
  const rows = resources.spawns.filter((row) => row.definition === 254);
  assert.equal(rows.length, 1);
  assert.deepEqual([rows[0]!.map, rows[0]!.x, rows[0]!.y], [0, 118, 113]);
  const moved = merchantsFromSpawns([{ ...rows[0]!, x: 119, y: 114 }]);
  assert.deepEqual([moved[0]!.x, moved[0]!.y, moved[0]!.shop], [119, 114, 2]);
  const sim = fixture(),
    f = await worldFixture({ world: sim.world });
  try {
    const npc = [...sim.world.merchants.values()].find((m) => m.definition === 254)!;
    const actor = {
      id: 4800,
      hero: { Name: "GuardHero", MapNumber: 0, MapPosX: npc.x, MapPosY: npc.y, MapDir: 3, Life: 60, PkLevel: 3 },
    } as any;
    // sync is a no-op for an unregistered probe; merchant admission itself never opens a window.
    assert.equal(sim.world.merchant(actor, npc.id), npc);
    for (const patch of [{ MapNumber: 3 }, { PkLevel: 5 }, { MapPosX: npc.x + 6 }, { MapPosY: npc.y - 6 }])
      assert.equal(sim.world.merchant({ ...actor, hero: { ...actor.hero, ...patch } }, npc.id), null);
  } finally {
    await f.close();
  }
});
test(
  "real Pasi purchase/learn/staff equip/cast/sale/reentry flow commits once across lost commerce and learning replies",
  { timeout: 30000 },
  async () => {
    const sim = fixture(),
      f = await worldFixture({ world: sim.world, dropFirstCommerceReply: true, dropScrollReplies: 1 }),
      clients: any[] = [];
    try {
      const { NativeSession } = await source("/apps/desktop/session.ts"),
        { readBundledLoginProfile } = await source("/apps/desktop/bundled-login-profile.ts"),
        { readSkillMetadata, readInventoryMetadata } = await source("/apps/desktop/inventory-assets.ts"),
        { potionUseRequest } = await source("/packages/protocol/src/item-use.ts"),
        profile = await readBundledLoginProfile(clientRoot),
        costs = await readSkillMetadata(join(clientRoot, "assets/client")),
        itemRows = await readInventoryMetadata(join(clientRoot, "assets/client")),
        dimensions = new Map(itemRows.map((row: any) => [row.definition, { width: row.width, height: row.height }])),
        catalog = await readItemCatalog(""),
        stock = shopStock(catalog, 2),
        npc = [...sim.world.merchants.values()].find((m) => m.definition === 254)!,
        initialMoney = 5000000,
        packets: Buffer[] = [];
      async function connect(create = false) {
        const c = new NativeSession(
          { host: "127.0.0.1", port: f.csPort },
          profile,
          () => {},
          (s: string) => Buffer.from(s, "ascii"),
          new Map(costs.map((row: any) => [row.definition, row])),
          new Map(itemRows.map((row: any) => [row.definition, row])),
          sim.terrain,
        );
        clients.push(c);
        const recv = c.receive.bind(c);
        c.receive = (p: Uint8Array, s: number | null) => {
          packets.push(Buffer.from(p));
          recv(p, s);
        };
        await c.refresh();
        await c.chooseServer(0);
        await until(() => c.snapshot().phase === "login", "login missing");
        c.login("Audio", "TestPass");
        await until(() => c.snapshot().phase === "characters", "roster missing");
        if (create) {
          c.createCharacter("PasiHero", 0);
          await until(() => c.snapshot().characters.length === 1, "create missing");
          await f
            .db("Character")
            .where("Name", "PasiHero")
            .update({ Money: initialMoney, Energy: 700, Strength: 300, MapPosX: npc.x, MapPosY: npc.y - 1 });
        }
        c.chooseCharacter(0);
        await until(
          () =>
            c.snapshot().phase === "selected" &&
            c.snapshot().inventory !== null &&
            c.snapshot().creatures?.some((m: any) => m.id === npc.id) &&
            c.snapshot().speeds !== null,
          "Pasi entry missing",
        );
        return c;
      }
      let c = await connect(true),
        money = initialMoney;
      const open = async () => {
        c.talkToShop(npc.id);
        await until(() => c.snapshot().npcConversation?.items?.length === 28, "Pasi stock missing");
      };
      const buy = async (id: number) => {
        const offer = c.snapshot().npcConversation.items.find((i: any) => i.definition === id);
        assert.ok(offer);
        packets.length = 0;
        c.purchaseShopItem(offer.slot);
        money -= stock.find((s) => (s.bytes[0]! | ((s.bytes[7]! & 128) << 1)) === id)!.buy;
        await until(
          () => c.snapshot().shopPurchase?.pending === false && c.snapshot().entry.money === money,
          "purchase missing",
        );
        const item = c.snapshot().inventory.find((i: any) => i.definition === id);
        assert.ok(item);
        assert.deepEqual(
          packets.filter((p) => [0x22, 0x32].includes(p[2]!)).map((p) => p[2]),
          [0x22, 0x32],
        );
        return item.slot;
      };
      await open();
      const serials: number[] = [];
      for (const [id, skill] of [
        [483, 4],
        [490, 11],
        [482, 3],
        [481, 2],
        [486, 7],
        [480, 1],
        [485, 6],
        [484, 5],
        [487, 8],
        [488, 9],
        [489, 10],
        [492, 13],
        [493, 14],
      ]) {
        const slot = await buy(id!),
          before = await f.db("Character").where("Name", "PasiHero").first();
        serials.push(before.Inventory.readUInt32BE(slot * 10 + 3));
        assert.equal(before.Inventory[slot * 10 + 2], 0);
        packets.length = 0;
        c.send(potionUseRequest(slot, c.outgoingSequence, profile));
        c.outgoingSequence = (c.outgoingSequence + 1) & 255;
        await until(
          () =>
            c.snapshot().skills.some((s: any) => s.definition === skill) &&
            !c.snapshot().inventory.some((i: any) => i.slot === slot),
          "purchased scroll learning missing",
        );
        assert.deepEqual(
          packets.filter((p) => p[2] === 0xf3 || p[2] === 0x28).map((p) => p[2]),
          [0xf3, 0x28],
        );
        assert.equal((await auditItemLocations(f.db)).ok, true);
      }
      assert.deepEqual(f.commerceAttempts[0], f.commerceAttempts[1]);
      assert.deepEqual(f.scrollAttempts[0], f.scrollAttempts[1]);
      assert.equal(f.scrollAttempts.length, 14);
      const duplicate = await buy(483),
        dupRow = await f.db("Character").where("Name", "PasiHero").first();
      serials.push(dupRow.Inventory.readUInt32BE(duplicate * 10 + 3));
      c.sellInventoryPotion(duplicate);
      money += 100;
      await until(
        () => c.snapshot().shopSale?.pending === false && c.snapshot().entry.money === money,
        "scroll sale missing",
      );
      const staffSlot = await buy(160),
        staffRow = await f.db("Character").where("Name", "PasiHero").first(),
        staffBytes = Buffer.from(staffRow.Inventory.subarray(staffSlot * 10, staffSlot * 10 + 10));
      serials.push(staffBytes.readUInt32BE(3));
      assert.equal(staffBytes[2], 34);
      c.closeNpcConversation();
      await until(() => c.snapshot().npcConversation === null, "close before equip missing");
      c.moveInventoryItem(staffSlot, 0, dimensions);
      await until(
        () =>
          c.snapshot().inventoryMove?.pending === false &&
          c.snapshot().inventory.some((i: any) => i.slot === 0 && i.definition === 160),
        "staff equip missing",
      );
      const skillSlot = c.snapshot().skills.find((s: any) => s.definition === 7).slot;
      c.castAtMonster(skillSlot, 512);
      await until(
        () => c.snapshot().entry.mana === 22 && c.snapshot().targetSkill?.pending === false,
        "learned staff cast missing",
      );
      assert.ok(sim.monster.life < 5000);
      assert.equal(sim.monster.viewState, 2, "purchased Ice applies cold even with AI disabled");
      c.moveInventoryItem(0, 12, dimensions);
      await until(
        () =>
          c.snapshot().inventoryMove?.pending === false &&
          c.snapshot().inventory.some((i: any) => i.slot === 12 && i.definition === 160),
        "staff bag return missing",
      );
      const worn = await f.db("Character").where("Name", "PasiHero").first();
      assert.equal(worn.Inventory[122], 33);
      assert.deepEqual(worn.Inventory.subarray(123, 130), staffBytes.subarray(3));
      await open();
      const sale = equipmentPrice(catalog.definitions.get(160)!, staffBytes[1]!, staffBytes[7]!, 33)!;
      c.sellInventoryPotion(12);
      money += sale.sell;
      await until(
        () => c.snapshot().shopSale?.pending === false && c.snapshot().entry.money === money,
        "staff sale missing",
      );
      assert.equal(new Set(serials).size, 15);
      const reservations = await f.db.withSchema("mu_runtime").table("item_serials");
      assert.equal(reservations.length, 15);
      for (const serial of serials)
        assert.equal((await f.db.withSchema("mu_runtime").table("item_locations").where("serial", serial)).length, 0);
      c.disconnect();
      await until(
        () => ![...sim.world.actors.values()].some((a) => a.hero.Name === "PasiHero"),
        "disconnect cleanup missing",
      );
      c = await connect();
      assert.equal(c.snapshot().inventory.length, 0);
      assert.equal(c.snapshot().entry.money, money);
      assert.equal(c.snapshot().entry.mana, 22);
      assert.deepEqual(
        c.snapshot().skills.map((s: any) => s.definition),
        [17, 4, 11, 3, 2, 7, 1, 6, 5, 8, 9, 10, 13, 14],
      );
      assert.equal((await auditItemLocations(f.db)).ok, true);
    } finally {
      clients.forEach((c) => c.disconnect());
      await f.close();
    }
  },
);
