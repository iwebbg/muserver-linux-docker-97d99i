import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { worldFixture, source, clientRoot, until } from "./world-fixture.ts";
import { Characters } from "../../dataserver/src/characters.ts";
import { Sessions } from "../../authserver/src/sessions.ts";
import { auditItemLocations } from "../../dataserver/src/items/audit.ts";
test(
  "an elf heals a wounded party member over the socket: the member's own connection commits the Life, the caster pays the MP",
  { timeout: 60000 },
  async () => {
    const f = await worldFixture(),
      clients: any[] = [];
    try {
      const store = new Characters(f.db),
        sessions = new Sessions(f.db, f.secret),
        owner = randomUUID();
      for (const [account, name, classCode, x] of [
        ["Audio", "HealElf", 32, 140],
        ["Other", "HealMate", 16, 141],
      ] as const) {
        const connection = randomUUID(),
          login = await sessions.login({
            account,
            password: "TestPass",
            owner,
            connection,
            ip: "127.0.0.1",
            server: "Heal",
          });
        if (login.result !== 1) throw Error("login failed");
        const lease = { account: login.account, owner, connection, token: login.token };
        await store.create({ ...lease, name, classCode });
        const magic = Buffer.alloc(60, 255);
        if (name === "HealElf") magic.set([26, 0, 0], 0);
        await f
          .db("Character")
          .where("Name", name)
          .update({
            MagicList: magic,
            Energy: 400,
            Life: name === "HealElf" ? 300 : 50,
            MaxLife: 500,
            Mana: 300,
            MaxMana: 300,
            MapNumber: 0,
            MapPosX: x,
            MapPosY: 130,
          });
        await sessions.release(lease);
      }
      const { NativeSession } = await source("/apps/desktop/session.ts"),
        { readBundledLoginProfile } = await source("/apps/desktop/bundled-login-profile.ts"),
        { partyInvitationRequest, partyInvitationAnswer } = await source("/packages/protocol/src/party-invitation.ts"),
        { elfSupportRequest } = await source("/packages/protocol/src/skill-cast.ts"),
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
        const c3 = (make: (seq: number) => Uint8Array) => {
          client.send(make(client.outgoingSequence));
          client.outgoingSequence = (client.outgoingSequence + 1) & 255;
        };
        return { client, packets, c3 };
      };
      const A = await connect("Audio"),
        B = await connect("Other"),
        actors = [...f.world.actors.values()],
        a = actors.find((x) => x.hero.Name === "HealElf")!,
        b = actors.find((x) => x.hero.Name === "HealMate")!,
        row = (name: string) => f.db("Character").where("Name", name).first();
      assert.ok(a && b);
      await until(() => a.visible.has(b.id) && b.visible.has(a.id), "viewports missing");
      A.c3((seq) => partyInvitationRequest(b.id, seq, profile));
      await until(() => B.packets.some((p) => p[2] === 0x40), "party invitation missing");
      B.c3((seq) => partyInvitationAnswer(a.id, true, seq, profile));
      await until(() => f.world.parties.sameParty(a, b), "party missing");
      // Heal is refused for free until the pair is in the party (checked above by order), now cast it.
      A.c3((seq) => elfSupportRequest(26, b.id, seq, profile, 0));
      await until(async () => (await row("HealMate")).Life > 50, "member heal commit missing");
      const mate = await row("HealMate"),
        elf = await row("HealElf");
      assert.equal(mate.Life, 50 + 5 + 80, "(level+1)*5 + energy/5 lands on the member");
      assert.equal(b.hero.Life, mate.Life, "the member's live hero follows its own durable Life");
      assert.ok(elf.Mana < 300, "the caster pays the MP");
      assert.equal(elf.Life, 300, "the caster's Life is untouched");
      assert.ok(
        B.packets.some((p) => p[2] === 0x26 && p[3] === 0xff && p.readUInt16BE(4) === mate.Life),
        "the member gets its Life refill",
      );
    } finally {
      for (const client of clients) client.close?.();
      await f.close();
    }
  },
);
