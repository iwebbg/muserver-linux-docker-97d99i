import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { worldFixture, source, clientRoot, until } from "./world-fixture.ts";
import { readTradeMapSettings } from "../src/config/trade-maps.ts";
import { Characters } from "../../dataserver/src/characters.ts";
import { Sessions } from "../../authserver/src/sessions.ts";
import { auditItemLocations } from "../../dataserver/src/items/audit.ts";
const apple = Buffer.from([192, 0, 2, 0, 1, 0x86, 0xa1, 128, 17, 29]),
  cherry = Buffer.from([193, 0, 1, 0, 1, 0x86, 0xa2, 128, 17, 29]);
async function scenario(mode: "complete" | "cancel" | "blocked") {
  {
    {
      const f = await worldFixture(
          mode === "blocked"
            ? { gameOptions: { tradeMaps: readTradeMapSettings({ MU_TRADE_IN_LORENCIA: "0" }) } }
            : undefined,
        ),
        clients: any[] = [];
      try {
        const store = new Characters(f.db),
          sessions = new Sessions(f.db, f.secret),
          owner = randomUUID();
        for (const [account, name, bag, Money, x] of [
          ["Audio", "TradeAlpha", [[12, apple]], 1000, 140],
          ["Other", "TradeBravo", [[13, cherry]], 500, 141],
        ] as const) {
          const connection = randomUUID(),
            login = await sessions.login({
              account,
              password: "TestPass",
              owner,
              connection,
              ip: "127.0.0.1",
              server: "Trade",
            });
          if (login.result !== 1) throw Error("login failed");
          const lease = { account: login.account, owner, connection, token: login.token };
          await store.create({ ...lease, name, classCode: 16 });
          const inventory = Buffer.from((await f.db("Character").where("Name", name).first()).Inventory);
          for (const [slot, item] of bag) item.copy(inventory, slot * 10);
          await f
            .db("Character")
            .where("Name", name)
            .update({ Inventory: inventory, Money, MapNumber: 0, MapPosX: x, MapPosY: 130 });
          await sessions.release(lease);
        }
        const { NativeSession } = await source("/apps/desktop/session.ts"),
          { readBundledLoginProfile } = await source("/apps/desktop/bundled-login-profile.ts"),
          { tradeRequest, tradeInvitationAnswer } = await source("/packages/protocol/src/trade.ts"),
          { tradeMoneyRequest, tradeReadyRequest, tradeCancelRequest } = await source(
            "/packages/protocol/src/trade-lifecycle.ts",
          ),
          { tradeItemMoveRequest } = await source("/packages/protocol/src/inventory-move.ts"),
          profile = await readBundledLoginProfile(clientRoot);
        const connect = async (account: string) => {
          const packets: Buffer[] = [],
            client = new NativeSession(
              { host: "127.0.0.1", port: f.csPort },
              profile,
              () => {},
              (name: string) => Buffer.from(name, "ascii"),
            ),
            receive = client.receive.bind(client);
          client.receive = (packet: Uint8Array, sequence: number | null) => {
            packets.push(Buffer.from(packet));
            receive(packet, sequence);
          };
          clients.push(client);
          await client.refresh();
          await client.chooseServer(0);
          await until(() => client.snapshot().phase === "login", "login ready");
          client.login(account, "TestPass");
          await until(() => client.snapshot().phase === "characters", "roster ready");
          client.chooseCharacter(0);
          await until(() => client.snapshot().phase === "selected", "entry ready");
          const send = (packet: Uint8Array) => client.send(packet),
            c3 = (make: (seq: number) => Uint8Array) => {
              client.send(make(client.outgoingSequence));
              client.outgoingSequence = (client.outgoingSequence + 1) & 255;
            };
          return { client, packets, send, c3, count: (op: number) => packets.filter((p) => p[2] === op).length };
        };
        const A = await connect("Audio"),
          B = await connect("Other"),
          actors = [...f.world.actors.values()],
          a = actors.find((x) => x.hero.Name === "TradeAlpha")!,
          b = actors.find((x) => x.hero.Name === "TradeBravo")!;
        assert.ok(a && b);
        const bag = async (name: string) =>
          Buffer.from((await f.db("Character").where("Name", name).first()).Inventory);
        const item = (bytes: Buffer, slot: number) => ({
          slot,
          definition: bytes[0]! | ((bytes[7]! & 128) << 1),
          flags: bytes[1]!,
          durability: bytes[2]!,
          options: bytes[7]!,
        });
        const open = async () => {
          const before = [B.count(0x36), A.count(0x37), B.count(0x37)];
          A.c3((seq) => tradeRequest(b.id, seq, profile));
          await until(() => B.count(0x36) === before[0]! + 1, "invitation missing");
          B.send(tradeInvitationAnswer(true, profile.rolling));
          await until(() => A.count(0x37) === before[1]! + 1 && B.count(0x37) === before[2]! + 1, "window missing");
        };
        if (mode === "blocked") {
          const { decodeSystemNotice } = await source("/packages/protocol/src/system-notice.ts");
          A.c3((seq) => tradeRequest(b.id, seq, profile));
          await until(() => A.count(0x0d) > 0, "refusal notice missing");
          assert.equal(
            Buffer.from(decodeSystemNotice(A.packets.find((p) => p[2] === 0x0d)!)!.textBytes).toString("ascii"),
            "Trading is disabled in Lorencia!",
          );
          assert.equal(B.count(0x36), 0, "no invitation reaches the target");
          assert.equal(f.world.trades.has(a), false);
          return;
        }
        await open();
        assert.equal(A.packets.filter((p) => p[2] === 0x37).at(-1)![3], 1);
        assert.equal(f.world.trades.isOpen(a) && f.world.trades.isOpen(b), true);
        if (mode === "cancel") {
          const lists = A.packets.filter((p) => p[0] === 0xc2 && p[3] === 0xf3 && p[4] === 0x10).length,
            before = await bag("TradeAlpha");
          A.c3((seq) => tradeItemMoveRequest(item(apple, 12), 0, seq, profile, 0, 1));
          await until(() => B.count(0x39) === 1, "offer missing");
          A.c3((seq) => tradeCancelRequest(seq, profile));
          await until(() => A.count(0x3d) === 1 && B.count(0x3d) === 1, "cancel result missing");
          assert.equal(A.packets.find((p) => p[2] === 0x3d)![3], 0);
          assert.equal(B.packets.find((p) => p[2] === 0x3d)![3], 0);
          assert.deepEqual(await bag("TradeAlpha"), before, "a cancelled trade changes nothing");
          assert.ok(
            A.packets.filter((p) => p[0] === 0xc2 && p[3] === 0xf3 && p[4] === 0x10).length > lists,
            "the bag list is sent again",
          );
          assert.equal(f.world.trades.has(a) || f.world.trades.has(b), false);
          return;
        }
        // Alpha offers the apple, Bravo the cherry, both offer zen.
        A.c3((seq) => tradeItemMoveRequest(item(apple, 12), 0, seq, profile, 0, 1));
        B.c3((seq) => tradeItemMoveRequest(item(cherry, 13), 5, seq, profile, 0, 1));
        await until(() => B.count(0x39) === 1 && A.count(0x39) === 1, "offers missing");
        A.send(tradeMoneyRequest(100, profile.rolling));
        B.send(tradeMoneyRequest(40, profile.rolling));
        await until(() => B.count(0x3b) === 1 && A.count(0x3b) === 1, "money offers missing");
        assert.equal(f.world.trades.agreedMoney(a), 100);
        A.c3((seq) => tradeReadyRequest(true, seq, profile));
        await until(() => B.packets.some((p) => p[2] === 0x3c && p[3] === 1), "partner ready missing");
        assert.deepEqual(
          [...(await bag("TradeAlpha")).subarray(120, 130)],
          [...apple],
          "nothing moves before both agree",
        );
        B.c3((seq) => tradeReadyRequest(true, seq, profile));
        await until(() => A.count(0x3d) === 1 && B.count(0x3d) === 1, "trade result missing");
        assert.equal(A.packets.find((p) => p[2] === 0x3d)![3], 1);
        assert.equal(B.packets.find((p) => p[2] === 0x3d)![3], 1);
        const alpha = await bag("TradeAlpha"),
          bravo = await bag("TradeBravo");
        assert.deepEqual([...alpha.subarray(120, 130)], [...cherry], "Alpha received the cherry in the freed slot");
        assert.deepEqual([...bravo.subarray(130, 140)].length, 10);
        assert.equal(bravo.subarray(120, 150).includes(apple[6]!), true);
        assert.deepEqual(
          [
            (await f.db("Character").where("Name", "TradeAlpha").first()).Money,
            (await f.db("Character").where("Name", "TradeBravo").first()).Money,
          ],
          [940, 560],
        );
        assert.equal(a.hero.Money, 940, "the live hero follows the durable result");
        assert.equal(b.hero.Money, 560);
        assert.equal((await auditItemLocations(f.db)).ok, true);
        assert.equal(f.world.trades.has(a) || f.world.trades.has(b), false);
      } finally {
        for (const client of clients) client.close?.();
        await f.close();
      }
    }
  }
}
test(
  "two real clients trade items and zen through the socket: invitation, offers, ready flags and atomic settlement",
  { timeout: 60000 },
  () => scenario("complete"),
);
test("a cancelled socket trade changes nothing and the client gets its bag list again", { timeout: 60000 }, () =>
  scenario("cancel"),
);
test("MU_TRADE_IN_<map>=0 refuses a trade request in that map with its MSG26x notice", { timeout: 60000 }, () =>
  scenario("blocked"),
);
test("trade map settings default to enabled and are validated", () => {
  const all = readTradeMapSettings({});
  for (let map = 0; map <= 10; map++) assert.equal(all.refusal(map), undefined);
  const some = readTradeMapSettings({ MU_TRADE_IN_ICARUS: "0", MU_TRADE_IN_LOST_TOWER: "0" });
  assert.equal(some.refusal(10), 273);
  assert.equal(some.refusal(4), 268);
  assert.equal(some.refusal(9), undefined);
  assert.throws(() => readTradeMapSettings({ MU_TRADE_IN_NORIA: "2" }), /Invalid/);
});
