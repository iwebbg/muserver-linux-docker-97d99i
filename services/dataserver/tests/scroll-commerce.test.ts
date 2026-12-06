import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile, writeFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { scrollPrice, shopStock, commerce } from "../src/items/commerce.ts";
import { repairPrice, repairInventory } from "../src/items/repair.ts";
import { equipmentPrice, equipmentDurability } from "../src/items/equipment-price.ts";
import { readItemCatalog } from "../src/items/catalog.ts";
import { auditItemLocations } from "../src/items/audit.ts";
import { Characters } from "../src/characters.ts";
import { Sessions } from "../../authserver/src/sessions.ts";
import { worldFixture, source } from "../../gameserver/tests/world-fixture.ts";
const catalog = await readItemCatalog(""),
  definition = (bytes: Buffer) => bytes[0]! | ((bytes[7]! & 128) << 1);
test(
  "scroll fixed BuyMoney path matches1624 literal CItem::Value states including zero durability and raw-price sale rounding",
  { timeout: 30000 },
  async () => {
    const temp = await mkdtemp(join(tmpdir(), "mu-scroll-price-"));
    try {
      const source = (
          await readFile(
            "/home/zdev/Documents/GitHub/MU-0.97d-Full/Source/MuServer/gameserver/GameServer/common/zzzitem.cpp",
            "utf8",
          )
        ).replace(/\r/g, ""),
        a = source.indexOf("void CItem::Value()"),
        b = source.indexOf("int Level = (int)sqrt", a);
      assert.ok(a > 0 && b > a);
      const binary = join(temp, "price"),
        cpp = binary + ".cpp";
      await writeFile(
        cpp,
        `#include <iostream>\n#include <cstdint>\nusing DWORD=uint32_t;struct ITEM_ATTRIBUTE{int BuyMoney=0;}ItemAttribute[512];class CItem{public:int m_Type=483;DWORD m_BuyMoney=0,m_SellMoney=0;void Value();};\n${source.slice(a, b)}throw 1;}\nint main(){int n;std::cin>>n;while(n--){CItem i;int price;std::cin>>i.m_Type>>price;ItemAttribute[i.m_Type].BuyMoney=price;i.Value();std::cout<<i.m_BuyMoney<<" "<<i.m_SellMoney<<"\\n";}}`,
      );
      const build = spawnSync("g++", ["-std=c++17", "-O0", cpp, "-o", binary], { encoding: "utf8", timeout: 15000 });
      assert.equal(build.status, 0, build.stderr);
      const input: number[][] = [],
        expected: number[][] = [];
      const add = (id: number, price: number, durability: number) => {
        const actual = scrollPrice({ ...catalog.definitions.get(id)!, price }, 0, 128, durability)!;
        assert.ok(actual);
        input.push([id, price]);
        expected.push([actual.buy, actual.sell]);
      };
      for (const id of [480, 481, 482, 483, 484, 485, 486, 487, 488, 489, 490, 492, 493])
        for (const price of [1, 2, 3, 99, 100, 101, 299, 300, 306, 999, 1000, 1001, 1152, 1999, 10914, 2147483647])
          for (const durability of [0, 127, 255]) add(id, price, durability);
      for (let i = 0; i < 1000; i++)
        add(
          [480, 481, 482, 483, 484, 485, 486, 487, 488, 489, 490, 492, 493][i % 13]!,
          1 + ((Math.imul(i + 1, 1103515245) >>> 0) % 2147483647),
          i % 256,
        );
      const run = spawnSync(binary, [], {
        input: input.length + "\n" + input.map((row) => row.join(" ")).join("\n") + "\n",
        encoding: "utf8",
        timeout: 10000,
      });
      assert.equal(run.status, 0, run.stderr);
      assert.deepEqual(
        run.stdout
          .trim()
          .split("\n")
          .map((line) => line.split(" ").map(Number)),
        expected,
      );
      assert.equal(expected.length, 1624);
      assert.deepEqual(scrollPrice({ ...catalog.definitions.get(483)!, price: 1999 }, 0, 128, 0), {
        buy: 1900,
        sell: 660,
      });
      for (const patch of [
        { id: 494 },
        { group: 14 },
        { serial: false },
        { width: 2 },
        { height: 1 },
        { price: 0 },
        { price: -1 },
        { price: 2147483648 },
        { price: 1.5 },
      ])
        assert.equal(scrollPrice({ ...catalog.definitions.get(483)!, ...patch }, 0, 128, 0), null);
      for (const [flags, options, durability] of [
        [8, 128, 0],
        [4, 128, 0],
        [128, 128, 0],
        [1, 128, 0],
        [0, 129, 0],
        [0, 0, 0],
        [0, 128, -1],
        [0, 128, 256],
        [0, 128, 0.5],
      ])
        assert.equal(scrollPrice(catalog.definitions.get(483)!, flags!, options!, durability!), null);
    } finally {
      await rm(temp, { recursive: true, force: true });
    }
  },
);
test("Pasi offers13 reviewed equipment rows and13 active scrolls with original Windows resource prices and source grid gaps", async () => {
  const stock = shopStock(catalog, 2),
    { readInventoryMetadata } = await source("/apps/desktop/inventory-assets.ts"),
    { itemPrice } = await source("/packages/game/src/item-price.ts"),
    metadata = await readInventoryMetadata("/home/zdev/Downloads/DarksTeam 97d99i Client");
  assert.equal(stock.length, 28);
  assert.equal(stock.filter((s) => definition(s.bytes) < 480).length, 13);
  const scrolls = stock.filter((s) => definition(s.bytes) >= 480);
  assert.deepEqual(
    scrolls.map((s) => definition(s.bytes)),
    [483, 490, 482, 485, 481, 486, 480, 484, 487, 488, 489, 491, 492, 493, 495],
  );
  for (let i = 1; i < scrolls.length; i++)
    assert.ok(scrolls[i]!.slot > scrolls[i - 1]!.slot, "active scroll rows keep source grid order");
  assert.deepEqual(
    scrolls.map((s) => [
      definition(s.bytes),
      s.buy,
      scrollPrice(catalog.definitions.get(definition(s.bytes))!, 0, 128, 0)!.sell,
    ]),
    [
      [483, 300, 100],
      [490, 1100, 380],
      [482, 2900, 990],
      [485, 6100, 2000],
      [481, 10900, 3600],
      [486, 17500, 5800],
      [480, 28900, 9600],
      [484, 44100, 14700],
      [487, 63700, 21200],
      [488, 117600, 39200],
      [489, 194100, 64700],
      [491, 345500, 115100],
      [492, 428000, 142600],
      [493, 647600, 215800],
      [495, 320400, 106800],
    ],
  );
  for (const s of stock) {
    const id = definition(s.bytes),
      price =
        scrollPrice(catalog.definitions.get(id)!, s.bytes[1]!, s.bytes[7]!, s.bytes[2]!) ??
        equipmentPrice(catalog.definitions.get(id)!, s.bytes[1]!, s.bytes[7]!, s.bytes[2]!)!;
    assert.ok(price);
    for (const mode of ["buy", "sell"] as const)
      assert.equal(
        price[mode],
        itemPrice(
          {
            definition: id,
            level: (s.bytes[1]! >> 3) & 15,
            flags: s.bytes[1]!,
            options: s.bytes[7]!,
            durability: s.bytes[2]!,
          },
          metadata.find((m: any) => m.definition === id),
          mode,
        ),
        `${id} ${mode}`,
      );
  }
});
test("scroll purchases require a real1x2 bag fit, consume exact funds, never merge and retain unsupported rows as holes", () => {
  const row = shopStock(catalog, 2).find((s) => definition(s.bytes) === 483)!,
    empty = Buffer.alloc(760, 255),
    first = commerce(empty, row.buy, catalog, 2, "buy", row.slot);
  assert.equal(first.ok, true);
  assert.equal(first.Money, 0);
  assert.equal(first.slot, 12);
  assert.equal(first.quantityUpdate, null);
  assert.equal(Buffer.from(first.Inventory, "hex")[122], 0);
  const insufficient = commerce(empty, row.buy - 1, catalog, 2, "buy", row.slot);
  assert.equal(insufficient.ok, false);
  assert.equal(insufficient.Money, row.buy - 1);
  assert.equal(insufficient.Inventory, empty.toString("hex"));
  const bought = Buffer.from(first.Inventory, "hex");
  bought.writeUInt32BE(42, 123);
  const second = commerce(bought, 1000, catalog, 2, "buy", row.slot);
  assert.equal(second.ok, true);
  assert.equal(second.slot, 13);
  assert.deepEqual(Buffer.from(second.Inventory, "hex").subarray(120, 130), bought.subarray(120, 130));
  const fragmented = Buffer.alloc(760, 255);
  for (let slot = 12; slot < 76; slot++)
    if (Math.floor((slot - 12) / 8) % 2 === 0)
      Buffer.from([193, 0, 1, 0, 0, 0, 0, 128, 0, 0]).copy(fragmented, slot * 10);
  assert.equal(commerce(fragmented, 1000, catalog, 2, "buy", row.slot).reason, "inventory_full");
  const sale = commerce(bought, 0, catalog, 2, "sell", 12);
  assert.equal(sale.ok, true);
  assert.equal(sale.Money, 100);
  assert.equal(sale.Inventory, empty.toString("hex"));
  assert.equal(
    commerce(bought, 2000000000, catalog, 5, "sell", 12).Money,
    2000000000,
    "ordinary active merchants share the sale contract and Zen cap",
  );
  assert.equal(commerce(empty, 1000, catalog, 1, "buy", row.slot).reason, "unsupported_shop");
  const customized = {
      ...catalog,
      definitions: new Map(catalog.definitions).set(483, { ...catalog.definitions.get(483)!, price: 1999 }),
    },
    custom = commerce(empty, 1900, customized, 2, "buy", row.slot);
  assert.equal(custom.ok, true);
  assert.equal(custom.Money, 0);
  const customBytes = Buffer.from(custom.Inventory, "hex");
  customBytes.writeUInt32BE(42, 123);
  assert.equal(commerce(customBytes, 0, customized, 2, "sell", 12).Money, 660);
});
test(
  "scroll commerce uses existing atomic serial reservations, receipt/race/rollback and authenticated Pasi stock API",
  { timeout: 30000 },
  async () => {
    const f = await worldFixture();
    try {
      const store = new Characters(f.db, catalog),
        sessions = new Sessions(f.db, f.secret),
        owner = randomUUID(),
        connection = randomUUID(),
        login = await sessions.login({
          account: "Audio",
          password: "TestPass",
          owner,
          connection,
          ip: "127.0.0.1",
          server: "Pasi",
        });
      if (login.result !== 1) throw Error("login failed");
      const lease = { account: login.account, owner, connection, token: login.token };
      await store.create({ ...lease, name: "PasiHero", classCode: 0 });
      const selected = await store.select({ ...lease, name: "PasiHero" }),
        stock = shopStock(catalog, 2),
        scroll = stock.find((s) => definition(s.bytes) === 483)!;
      await f.db("Character").where("Name", "PasiHero").update({ Money: scroll.buy });
      const row = () => f.db("Character").where("Name", "PasiHero").first(),
        state = () => f.db.withSchema("mu_runtime").table("session_leases").where("account_id", "Audio").first(),
        ledger = () => f.db.withSchema("mu_runtime").table("item_serials").orderBy("serial"),
        before = await row(),
        old = await state(),
        reserved = await ledger(),
        request = {
          ...lease,
          name: "PasiHero",
          epoch: selected.epoch,
          request: randomUUID(),
          revision: 0,
          shop: 2,
          kind: "buy" as const,
          slot: scroll.slot,
        },
        post = (path: string, body: unknown, auth = true) =>
          fetch(f.dataUrl + "/characters/" + path, {
            method: "POST",
            headers: { ...(auth ? { authorization: "Bearer " + f.secret } : {}), "content-type": "application/json" },
            body: JSON.stringify(body),
          });
      assert.equal((await post("stock", request, false)).status, 401);
      assert.equal((await post("stock", { ...request, epoch: randomUUID() })).status, 403);
      assert.equal((await post("stock", { ...request, shop: 1 })).status, 400);
      const response = await post("stock", request);
      assert.equal(response.status, 200);
      assert.equal(((await response.json()) as any).items.length, 28);
      await f.db.raw(
        "CREATE FUNCTION public.reject_scroll_buy() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'injected'; END; $$",
      );
      await f.db.raw(
        "CREATE TRIGGER reject_scroll_buy AFTER UPDATE OF inventory_revision ON mu_runtime.session_leases FOR EACH ROW EXECUTE FUNCTION public.reject_scroll_buy()",
      );
      await assert.rejects(store.commerce(request), { code: "P0001" });
      assert.deepEqual(await row(), before);
      assert.deepEqual(await state(), old);
      assert.deepEqual(await ledger(), reserved);
      assert.equal((await auditItemLocations(f.db)).ok, true);
      await f.db.raw("DROP TRIGGER reject_scroll_buy ON mu_runtime.session_leases");
      const replies = await Promise.all(Array.from({ length: 6 }, () => store.commerce(request))),
        reply = replies[0]!;
      for (const r of replies) assert.deepEqual(r, reply);
      assert.equal(reply.ok, true);
      assert.equal(reply.Money, 0);
      assert.equal(reply.revision, 1);
      const after = await row(),
        serial = after.Inventory.readUInt32BE(123);
      assert.ok(serial > 0 && serial < 0xffffffff);
      assert.equal((await ledger()).length, reserved.length + 1);
      assert.deepEqual(after.MagicList, before.MagicList);
      await assert.rejects(store.commerce({ ...request, request: randomUUID() }), { status: 409 });
      await assert.rejects(store.commerce({ ...request, slot: scroll.slot + 1 }), { status: 409 });
      const sale = { ...request, request: randomUUID(), revision: 1, kind: "sell" as const, slot: 12 },
        races = await Promise.allSettled([sale, { ...sale, request: randomUUID() }].map((q) => store.commerce(q)));
      assert.equal(races.filter((r) => r.status === "fulfilled").length, 1);
      assert.equal((races.find((r) => r.status === "rejected") as PromiseRejectedResult).reason.status, 409);
      assert.equal((await row()).Money, 100);
      assert.deepEqual((await row()).Inventory, before.Inventory);
      assert.equal((await ledger()).length, reserved.length + 1);
      assert.equal((await f.db.withSchema("mu_runtime").table("item_locations").where("serial", serial)).length, 0);
      assert.equal((await auditItemLocations(f.db)).ok, true);
    } finally {
      await f.close();
    }
  },
);

test(
  "staff commerce durability includes the actual OpenItemScript magic column before ItemGetDurability",
  { timeout: 30000 },
  async () => {
    const temp = await mkdtemp(join(tmpdir(), "mu-staff-commerce-"));
    try {
      const source = (
          await readFile(
            "/home/zdev/Documents/GitHub/MU-0.97d-Full/Source/MuServer/gameserver/GameServer/common/zzzitem.cpp",
            "utf8",
          )
        ).replace(/\r/g, ""),
        a = source.indexOf("int ItemGetDurability(int index,"),
        b = source.indexOf("\n}", a),
        sum = source.match(/p->Durability \+= p->MagicDurability;/)?.[0];
      assert.ok(a > 0 && b > a && sum);
      const binary = join(temp, "durability"),
        cpp = binary + ".cpp";
      await writeFile(
        cpp,
        `#include <iostream>\n#define MAKE_ITEMNUM(a,b) ((a)*32+(b))\nstruct Attr{int Durability=0,MagicDurability=0;}ItemAttribute[512];\n${source.slice(a, b + 2)}\nint main(){int n;std::cin>>n;while(n--){int id,level,excellent;std::cin>>id>>ItemAttribute[id].Durability>>ItemAttribute[id].MagicDurability>>level>>excellent;auto*p=&ItemAttribute[id];if(id/32<=5){${sum}}std::cout<<ItemGetDurability(id,level,excellent)<<"\\n";}}`,
      );
      const built = spawnSync("g++", ["-std=c++17", "-O0", cpp, "-o", binary], { encoding: "utf8", timeout: 15000 });
      assert.equal(built.status, 0, built.stderr);
      const input: number[][] = [],
        expected: number[] = [];
      for (const id of [160, 161, 162, 165])
        for (let level = 0; level <= 11; level++)
          for (const excellent of [0, 1]) {
            const metadata = catalog.definitions.get(id)!,
              actual = equipmentDurability(metadata, level, excellent);
            // Custom excellent admission still follows the existing option eligibility gate.
            if (actual === null) continue;
            input.push([id, metadata.durability, metadata.magicDurability, level, excellent]);
            expected.push(actual);
          }
      const run = spawnSync(binary, [], {
        input: input.length + "\n" + input.map((row) => row.join(" ")).join("\n") + "\n",
        encoding: "utf8",
        timeout: 10000,
      });
      assert.equal(run.status, 0, run.stderr);
      assert.deepEqual(run.stdout.trim().split("\n").map(Number), expected);
      assert.equal(expected.length, 96);
      assert.equal(equipmentDurability(catalog.definitions.get(160)!, 9), 34);
      const staff = catalog.definitions.get(160)!,
        cost = repairPrice(staff, 76, 0, 33, 0)!;
      assert.ok(cost > 0);
      const bytes = Buffer.alloc(760, 255);
      Buffer.from([160, 76, 33, 0, 0, 0, 42, 0, 17, 29]).copy(bytes, 120);
      const result = repairInventory(bytes, cost + 1, catalog, 1, 12, 0),
        expectedBytes = Buffer.from(bytes);
      expectedBytes[122] = 34;
      assert.equal(result.ok, true);
      assert.equal(result.Money, 1);
      assert.equal(result.Inventory, expectedBytes.toString("hex"));
    } finally {
      await rm(temp, { recursive: true, force: true });
    }
  },
);
