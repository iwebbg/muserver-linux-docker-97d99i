import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { parseGates, readGates, gateDestination, gateRequiredLevel } from "../src/gates.ts";
import { buildGateReference } from "./gate-reference.ts";
const source = (await readFile("/home/zdev/Downloads/muserver 97d+99i/Data/gate.txt", "utf8"))
  .split(/\r?\n/)
  .map((line) => line.split("//")[0]!.trim().split(/\s+/).map(Number))
  .filter((row) => row.length === 10);
test("Gate.json preserves every 83 gate.txt row with named fields and validates strictly", async () => {
  const gates = await readGates("config/gates");
  assert.equal(gates.size, 83);
  assert.equal(source.length, 83);
  for (const [gate, flag, map, startX, startY, endX, endY, targetGate, direction, level] of source)
    assert.deepEqual(
      { ...gates.get(gate!) },
      { gate, flag, map, startX, startY, endX, endY, targetGate, direction, level },
    );
  const doc = JSON.parse(await readFile("config/gates/Gate.json", "utf8"));
  for (const bad of [
    { gates: [{ ...doc.gates[0], extra: 1 }] },
    { gates: [{ ...doc.gates[0], map: 256 }] },
    { gates: [doc.gates[0], doc.gates[0]] },
    { gates: [{ ...doc.gates[0], targetGate: 99 }] },
    { gates: [{ ...doc.gates[0], level: 1.5 }] },
    { gates: [{ ...doc.gates[0], startX: undefined }] },
  ])
    assert.throws(() => parseGates(bad), /Invalid Gate.json/);
  assert.equal(gateRequiredLevel(gates.get(1)!, false), 20);
  assert.equal(gateRequiredLevel(gates.get(1)!, true), 12);
  assert.equal(gateRequiredLevel(gates.get(17)!, true), 0);
});
test("gate destinations match actual CGate::GetGate across all rows, blocked Map 0 cells and RNG draw counts", async () => {
  const directory = await mkdtemp(join(tmpdir(), "mu-gate-"));
  try {
    const binary = await buildGateReference(directory),
      gates = await readGates("config/gates");
    let seed = 7;
    const roll = () => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return seed >>> 17;
      },
      terrain = Buffer.from(Array.from({ length: 65536 }, () => (roll() % 3 === 0 ? [2, 4, 8, 1][roll() % 4]! : 0))),
      cases: { gate: number; draws: number[] }[] = [];
    for (const [gate] of source)
      for (let i = 0; i < 12; i++) cases.push({ gate: gate!, draws: Array.from({ length: 24 }, roll) });
    cases.push({ gate: 0, draws: [] }, { gate: 255, draws: [] });
    const input = [
        source.length,
        ...source.map((row) => row.join(" ")),
        terrain.join(" "),
        cases.length,
        ...cases.map((c) => `${c.gate} ${c.draws.length} ${c.draws.join(" ")}`),
      ].join("\n"),
      run = spawnSync(binary, [], { input, encoding: "utf8", timeout: 10000, maxBuffer: 1 << 24 });
    assert.equal(run.status, 0, run.stderr);
    const expected = cases.map((c) => {
      let at = 0;
      const d = gateDestination(gates, c.gate, () => c.draws[at++]!, terrain);
      return d ? [d.gate, d.x, d.y, d.map, d.direction, d.level, at].join(" ") : `-1 0 0 0 0 0 0`;
    });
    const actual = run.stdout.trim().split("\n");
    for (let i = 0; i < cases.length; i++) {
      // Source returns -1 with uninitialized outputs for an unknown gate.
      if (expected[i]!.startsWith("-1")) assert.ok(actual[i]!.startsWith("-1"), "unknown gate");
      else assert.equal(actual[i], expected[i], `gate ${cases[i]!.gate} case ${i}`);
    }
    assert.equal(cases.length, 83 * 12 + 2);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
