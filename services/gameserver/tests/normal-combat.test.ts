import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import {
  resolveNormalHit,
  normalAttack,
  damagePacket,
  attackActionPacket,
  deathPacket,
  killExperiencePacket,
} from "../src/normal-combat.ts";
import { deriveCombatProfile } from "../src/combat-profile.ts";
import { readCombatSettings } from "../src/config/combat.ts";
import { readItemDefinitions } from "../src/items/definitions.ts";
import type { Hero } from "../src/character-packets.ts";
import { buildNormalHitReference } from "./normal-hit-reference.ts";
import { source, clientRoot } from "./world-fixture.ts";
import { readGameProfile, encodeServerC3, decodePacket } from "../src/protocol.ts";
const definitions = await readItemDefinitions("config/items"),
  settings = readCombatSettings();
function profile(Class = 16, level = 1, strength = 28, dexterity = 20, right = -1, left = -1) {
  const bytes = Buffer.alloc(760, 255);
  for (const [slot, id] of [
    [0, right],
    [1, left],
  ] as const)
    if (id >= 0) {
      bytes.fill(0, slot * 10, slot * 10 + 10);
      bytes[slot * 10] = id & 255;
      bytes[slot * 10 + 2] = 50;
      bytes[slot * 10 + 7] = id >= 256 ? 128 : 0;
    }
  const h = {
    Class,
    cLevel: level,
    Strength: strength,
    Dexterity: dexterity,
    Energy: 10,
    Inventory: bytes.toString("hex"),
  } as Hero;
  const result = deriveCombatProfile(h, definitions, settings);
  assert.ok(result);
  return result;
}
test("source miss boundary, rare3% low-accuracy hit, critical maxima and zero/minimum damage preserve RNG order", () => {
  const p = {
    ...profile(),
    attackRate: 10,
    criticalPercent: 0,
    rightMin: 2,
    rightMax: 9,
    leftMin: 3,
    leftMax: 8,
    attackHand: "both" as const,
  };
  assert.deepEqual(
    resolveNormalHit(p, 1, { defense: 0, blocking: 5 }, () => 4),
    { damage: 0, flags: 32, wearWeapon: false },
  );
  let draws = 0;
  assert.deepEqual(
    resolveNormalHit(p, 1, { defense: 0, blocking: 11 }, () => {
      draws++;
      return 2;
    }),
    { damage: 1, flags: 0, wearWeapon: true },
  );
  assert.equal(draws, 3);
  assert.deepEqual(
    resolveNormalHit(p, 1, { defense: 0, blocking: 11 }, () => 3),
    { damage: 0, flags: 32, wearWeapon: false },
  );
  const raw = [9, 0, 0, 0];
  draws = 0;
  assert.deepEqual(
    resolveNormalHit({ ...p, criticalPercent: 100 }, 20, { defense: 4, blocking: 0 }, () => raw[draws++]!),
    { damage: 13, flags: 128, wearWeapon: true },
  );
  assert.equal(draws, 4);
  const zero = { ...p, rightMin: 0, rightMax: 0, leftMin: 0, leftMax: 0 };
  assert.equal(resolveNormalHit(zero, 1, { defense: 0, blocking: 0 }, () => 0).damage, 0);
  assert.deepEqual(
    resolveNormalHit(zero, 1, { defense: 1, blocking: 0 }, () => 0),
    { damage: 1, flags: 0, wearWeapon: false },
  );
  assert.equal(resolveNormalHit(zero, 20, { defense: 0, blocking: 0 }, () => 0).damage, 2);
});
test("normal damage rejects malformed state and raw random values instead of applying an invented hit", () => {
  const p = profile();
  for (const random of [() => -1, () => 32768, () => 0.5, () => NaN])
    assert.throws(() => resolveNormalHit(p, 1, { defense: 0, blocking: 0 }, random), /random/);
  for (const edited of [
    { ...p, attackRate: 0 },
    { ...p, rightMin: p.rightMax + 1 },
    { ...p, criticalPercent: -1 },
  ])
    assert.throws(() => resolveNormalHit(edited, 1, { defense: 0, blocking: 0 }), /state/);
  assert.throws(() => resolveNormalHit(p, 401, { defense: 0, blocking: 0 }), /state/);
  assert.throws(() => resolveNormalHit(p, 1, { defense: -1, blocking: 0 }), /state/);
});
test(
  "normal-hit results and RNG consumption match the source across1200 deterministic attack/defense cases",
  { timeout: 30000 },
  async () => {
    const temp = await mkdtemp(join(tmpdir(), "mu-normal-hit-"));
    try {
      const binary = await buildNormalHitReference(temp);
      let seed = 775377;
      const random = () => {
          seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
          return seed >>> 17;
        },
        fixtures: { input: string; expected: string }[] = [];
      const hands = [
        [-1, -1],
        [0, -1],
        [0, 32],
        [160, -1],
        [143, 128],
        [136, 135],
        [143, 145],
        [144, 135],
      ] as const;
      for (let i = 0; i < 1200; i++) {
        const level = 1 + (random() % 400),
          strength = random(),
          dexterity = random(),
          Class = [0, 16, 32, 48][random() % 4]!,
          [right, left] = hands[random() % hands.length]!,
          p = { ...profile(Class, level, strength, dexterity, right, left), criticalPercent: random() % 29 },
          target = { defense: random() % 10000, blocking: random() % 50000 },
          raw = Array.from({ length: 16 }, random);
        let draws = 0;
        const hit = resolveNormalHit(p, level, target, () => raw[draws++]!);
        fixtures.push({
          input: [
            level,
            strength,
            dexterity,
            Class >> 4,
            right,
            left,
            p.rightMin,
            p.rightMax,
            p.leftMin,
            p.leftMax,
            p.criticalPercent,
            target.defense,
            target.blocking,
            ...raw,
          ].join(" "),
          expected: [hit.damage, hit.flags, Number(hit.wearWeapon), draws].join(" "),
        });
      }
      const run = spawnSync(binary, [], {
        encoding: "utf8",
        input: [fixtures.length, ...fixtures.map((f) => f.input)].join("\n") + "\n",
        maxBuffer: 1048576,
        timeout: 10000,
      });
      assert.ifError(run.error);
      assert.equal(run.status, 0, run.stderr);
      const lines = run.stdout.trim().split("\n");
      assert.equal(lines.length, fixtures.length);
      lines.forEach((line, i) => assert.equal(fixtures[i]!.expected, line, `normal hit${i}`));
    } finally {
      await rm(temp, { recursive: true, force: true });
    }
  },
);
test("normal attack accepts only direct native C1/15/action100 with legal target and direction", async () => {
  const { normalAttackRequest } = await source("/packages/protocol/src/normal-attack.ts"),
    { readBundledLoginProfile } = await source("/apps/desktop/bundled-login-profile.ts"),
    client = await readBundledLoginProfile(clientRoot),
    wire = normalAttackRequest(512, 3, client),
    server = await readGameProfile("/home/zdev/Downloads/muserver 97d+99i/Data"),
    plain = decodePacket(Buffer.from(wire), server, 0).plain;
  assert.equal(plain.toString("hex"), "c1071502006403");
  assert.deepEqual(normalAttack(plain, wire[0]), { target: 512, direction: 3 });
  assert.throws(() => normalAttack(plain, 0xc3), /Unsupported/);
  for (const edited of [
    Buffer.from("c1071502006503", "hex"),
    Buffer.from("c1071502006408", "hex"),
    Buffer.from("c10715ffff6403", "hex"),
    plain.subarray(0, 6),
  ])
    assert.throws(() => normalAttack(edited, 0xc1));
});
test("damage/action/death/kill packets decode through the unchanged native client with exact source flag/truncation rules", async () => {
  const { decodeCombatReceipt } = await source("/packages/protocol/src/combat.ts"),
    { decodeActorAction } = await source("/packages/protocol/src/actor-action.ts");
  assert.equal(damagePacket(512, 200, 0x80).toString("hex"), "c10715020080c8");
  assert.deepEqual(decodeCombatReceipt(damagePacket(512, 200, 128)), {
    kind: "damage",
    target: 512,
    targetFlag: false,
    amount: 200,
    flags: 8,
  });
  assert.deepEqual(decodeCombatReceipt(damagePacket(512, 0, 32, true)), {
    kind: "damage",
    target: 512,
    targetFlag: true,
    amount: 0,
    flags: 2,
  });
  assert.equal(damagePacket(512, 0x12345).toString("hex"), "c1071502002345");
  assert.equal(damagePacket(512, 0x12345, 128).toString("hex"), "c1071502008345");
  assert.deepEqual(
    decodeCombatReceipt(damagePacket(512, 0x1388)),
    { kind: "damage", target: 512, targetFlag: false, amount: 0x388, flags: 1 },
    "native damage display uses12 bits; do not silently cap authoritative source damage",
  );
  assert.equal(attackActionPacket(4800, 3).toString("hex"), "c1071812c00364");
  assert.deepEqual(decodeActorAction(attackActionPacket(4800, 3)), { id: 4800, direction: 3, action: 100 });
  assert.equal(deathPacket(512).toString("hex"), "c105170200");
  assert.deepEqual(decodeCombatReceipt(deathPacket(512)), { kind: "death", target: 512 });
  assert.equal(killExperiencePacket(512, 0x123456, 200).toString("hex"), "c109160200345600c8");
  assert.deepEqual(decodeCombatReceipt(killExperiencePacket(512, 0x123456, 200, true)), {
    kind: "kill-experience",
    target: 512,
    targetFlag: true,
    experience: 0x3456,
    amount: 200,
  });
});
test("kill experience template is encoded as real C3 and preserves server sequence on the native decoder", async () => {
  const { readBundledLoginProfile } = await source("/apps/desktop/bundled-login-profile.ts"),
    { decodeGameWire } = await source("/packages/protocol/src/game-login.ts"),
    { decodeCombatReceipt } = await source("/packages/protocol/src/combat.ts"),
    client = await readBundledLoginProfile(clientRoot),
    server = await readGameProfile("/home/zdev/Downloads/muserver 97d+99i/Data");
  for (const sequence of [0, 255]) {
    const plain = killExperiencePacket(512, 1234, 100),
      wire = encodeServerC3(plain, sequence, server),
      decoded = decodeGameWire(wire, client.decrypt);
    assert.equal(wire[0], 0xc3);
    assert.equal(decoded.sequence, sequence);
    assert.equal(Buffer.from(decoded.packet).toString("hex"), plain.toString("hex"));
    assert.equal(decodeCombatReceipt(decoded.packet).experience, 1234);
  }
});
