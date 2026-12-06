import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { World, type Actor } from "../src/world.ts";
import { readSkillDefinitions } from "../src/skills/definitions.ts";
import { readItemDefinitions } from "../src/items/definitions.ts";
import { readSimulationSettings } from "../src/config/simulation.ts";
import { relayChat, relayWhisper, chatPacket, parseWhisper } from "../src/chat.ts";
import { source } from "./world-fixture.ts";
import { characterTemplate } from "../../dataserver/src/character-template.ts";
const items = await readItemDefinitions("config/items"),
  skills = await readSkillDefinitions();
function fixture() {
  let now = 0;
  const world = new World(
    new Map([[0, Buffer.alloc(65536)]]),
    () => now,
    undefined,
    readSimulationSettings({ MU_MONSTER_AI_ENABLED: "0" }),
    () => 0,
    items,
    undefined,
    () => 0,
    undefined,
    undefined,
    undefined,
    skills,
  );
  let next = 4800;
  const make = (name: string, level = 100, x = 100) => {
    const packets: Buffer[] = [],
      actor: Actor = {
        id: next++,
        account: name,
        epoch: randomUUID(),
        hero: {
          ...characterTemplate(16)!,
          Name: name,
          Class: 16,
          cLevel: level,
          Life: 50,
          MaxLife: 100,
          MapNumber: 0,
          MapPosX: x,
          MapPosY: 100,
          MapDir: 0,
          PkLevel: 3,
          CtlCode: 0,
          DbVersion: 1,
          Inventory: Buffer.alloc(760, 255).toString("hex"),
          MagicList: Buffer.alloc(60, 255).toString("hex"),
          Quest: "ff".repeat(50),
        } as Actor["hero"],
        revision: 0,
        visible: new Set(),
        send: (p) => packets.push(Buffer.from(p)),
        disconnect() {},
      };
    world.add(actor);
    return Object.assign(actor, {
      packets,
      of: (code: number) => packets.filter((p) => p[2] === code).map((p) => [...p]),
      results: () => packets.filter((p) => p[2] === 0x41).map((p) => p[3]),
    });
  };
  return { world, make, time: (v: number) => (now = v) };
}
const request = (opcode: number, name: string, text: string) => {
  const packet = Buffer.alloc(14 + text.length);
  packet.set([0xc1, packet.length, opcode]);
  packet.write(name, 3, "ascii");
  packet.write(text, 13, "ascii");
  return packet;
};
test("normal chat reaches the speaker and the viewport with the authenticated name and decodes in the web client", async () => {
  const { decodeNormalChat, decodeWhisper, decodeWhisperFailure } = await source("/packages/protocol/src/chat.ts"),
    { world, make } = fixture(),
    a = make("Speaker"),
    near = make("Near", 100, 103),
    far = make("Far", 100, 250);
  world.tick();
  assert.equal(relayChat(world, a, request(0, "Forged", "hello there")), true);
  for (const who of [a, near]) {
    const p = who.packets.filter((x) => x[2] === 0).at(-1)!,
      chat = decodeNormalChat(p);
    assert.equal(Buffer.from(chat.nameBytes).toString(), "Speaker", "the supplied name is ignored");
    assert.equal(Buffer.from(chat.textBytes).toString(), "hello there");
  }
  assert.equal(far.of(0).length, 0);
  assert.equal(a.of(0).length, 1, "the speaker hears it once");
  for (const text of ["/vault 1", "!notice", "@guild"]) assert.equal(relayChat(world, a, request(0, "x", text)), false);
  const whisper = chatPacket(2, "Speaker", "psst");
  assert.equal(Buffer.from(decodeWhisper(whisper).textBytes).toString(), "psst");
  assert.equal(decodeWhisperFailure(Buffer.from([0xc1, 4, 12, 0])), true);
  await world.close();
});
test("whispers reach the named player anywhere, are not echoed and fail for an absent name", async () => {
  const { world, make } = fixture(),
    a = make("Sender"),
    b = make("Target", 100, 250);
  relayWhisper(world, a, request(2, "Target", "secret"));
  assert.equal(b.of(2).length, 1);
  assert.equal(b.packets.find((p) => p[2] === 2)!.toString("ascii", 3, 9), "Sender");
  assert.equal(a.of(2).length, 0);
  relayWhisper(world, a, request(2, "Nobody", "hi"));
  assert.deepEqual(a.of(0x0c), [[0xc1, 4, 0x0c, 0]]);
  assert.throws(() => parseWhisper(request(2, "Target", "badé")), /whisper/i);
  assert.throws(() => parseWhisper(Buffer.from([0xc1, 14, 2, 84, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0])), /whisper/i);
  await world.close();
});
test("'~' chat goes to every party member and nobody else, and is dropped without a party", async () => {
  const { world, make } = fixture(),
    a = make("Leader"),
    b = make("Member", 100, 250),
    c = make("Outsider");
  relayChat(world, a, request(0, "x", "~anyone"));
  assert.equal(
    [a, b, c].every((m) => m.of(0).length === 0),
    true,
    "no party: nothing is sent",
  );
  world.parties.request(a, c.id);
  world.parties.answer(c, true, a.id);
  relayChat(world, a, request(0, "x", "~team talk"));
  assert.equal(b.of(0).length, 0);
  for (const m of [a, c])
    assert.equal(
      m.packets
        .filter((p) => p[2] === 0)
        .at(-1)!
        .toString("ascii", 13, 22),
      "team talk",
    );
  await world.close();
});
