import { requireBudget } from "../../../tools/testing/budget.mjs";
await requireBudget();
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { monsterPath } from "../src/monster-path.ts";
import { MonsterPathPool } from "../src/monster-path-pool.ts";
const header = "/home/zdev/Documents/GitHub/MU-0.97d-Full/Source/MuServer/gameserver/GameServer/common/ZzzPath.h";
test(
  "bounded PATH matches the supplied C++ header across deterministic terrain cases, including partial fallback",
  { timeout: 20000 },
  async () => {
    const temp = await mkdtemp(join(tmpdir(), "mu-path-reference-"));
    try {
      const cpp = join(temp, "reference.cpp"),
        binary = join(temp, "reference");
      await writeFile(
        cpp,
        `#include <cstring>\n#include <iostream>\n#include <new>\n#include "${header}"\nint main(){alignas(PATH) unsigned char storage[sizeof(PATH)]{}; PATH& p=*new(storage)PATH; unsigned char map[65536]{};p.SetMapDimensions(256,256,map);int sx,sy,tx,ty,n;while(std::cin>>sx>>sy>>tx>>ty>>n){memset(map,0,sizeof(map));for(int i=0,k;i<n;i++){std::cin>>k;map[k]=2;}bool ok=p.FindPath(sx,sy,tx,ty,true);if(!ok)ok=p.FindPath(sx,sy,tx,ty,false);int count=ok?p.GetPath():0;if(count<=1)count=0;std::cout<<count;for(int i=0;i<count;i++)std::cout<<" "<<(int)p.GetPathX()[i]<<":"<<(int)p.GetPathY()[i];std::cout<<"\\n";}}`,
      );
      const build = spawnSync("g++", ["-std=c++17", "-O0", cpp, "-o", binary], { encoding: "utf8", timeout: 10000 });
      assert.ifError(build.error);
      assert.equal(build.status, 0, build.stderr);
      let seed = 1234567;
      const random = () => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return seed / 4294967296;
      };
      const cases: { sx: number; sy: number; tx: number; ty: number; blocked: Set<number> }[] = [];
      for (let i = 0; i < 600; i++) {
        const sx = i % 7 === 0 ? 0 : 100,
          sy = i % 11 === 0 ? 255 : 100,
          tx = Math.max(0, Math.min(255, sx + Math.floor(random() * 25) - 12)),
          ty = Math.max(0, Math.min(255, sy + Math.floor(random() * 25) - 12)),
          blocked = new Set<number>();
        for (let x = Math.max(0, sx - 14); x <= Math.min(255, sx + 14); x++)
          for (let y = Math.max(0, sy - 14); y <= Math.min(255, sy + 14); y++)
            if (random() < 0.22) blocked.add(x + y * 256);
        blocked.delete(sx + sy * 256);
        cases.push({ sx, sy, tx, ty, blocked });
      }
      cases.push(
        { sx: 100, sy: 100, tx: 120, ty: 120, blocked: new Set() },
        { sx: 100, sy: 100, tx: 100, ty: 100, blocked: new Set() },
      );
      const run = spawnSync(binary, [], {
        input:
          cases.map((c) => `${c.sx} ${c.sy} ${c.tx} ${c.ty} ${c.blocked.size} ${[...c.blocked].join(" ")}`).join("\n") +
          "\n",
        encoding: "utf8",
        timeout: 10000,
        maxBuffer: 1048576,
      });
      assert.ifError(run.error);
      assert.equal(run.status, 0, run.stderr);
      const lines = run.stdout.trim().split("\n");
      assert.equal(lines.length, cases.length);
      let partial = 0;
      cases.forEach((c, i) => {
        const path = monsterPath({ x: c.sx, y: c.sy }, { x: c.tx, y: c.ty }, (x, y) => c.blocked.has(x + y * 256)),
          actual = path ? `${path.length} ${path.map((p) => `${p.x}:${p.y}`).join(" ")}` : "0";
        assert.equal(actual, lines[i], `case${i}: ${c.sx},${c.sy} -> ${c.tx},${c.ty}`);
        if (path && (path.at(-1)!.x !== c.tx || path.at(-1)!.y !== c.ty)) partial++;
      });
      assert.ok(partial > 0, "source fallback must remain partial when it cannot reach the requested tile");
    } finally {
      await rm(temp, { recursive: true, force: true });
    }
  },
);
test(
  "real path workers use immutable terrain snapshots and a bounded queue, then release all pending work",
  { timeout: 10000 },
  async () => {
    const terrain = Buffer.alloc(65536),
      pool = new MonsterPathPool(new Map([[0, terrain]]), 1, 1);
    try {
      const request = { map: 0, sx: 100, sy: 100, tx: 102, ty: 100, occupied: [] as number[] },
        job = pool.submit(request);
      terrain[101 + 100 * 256] = 8;
      request.occupied.push(101 + 100 * 256);
      assert.equal(pool.pending, 1);
      assert.equal(await pool.submit({ ...request, tx: 103 }), null, "queue overflow is bounded and refused");
      const path = await job;
      assert.deepEqual(path, [
        { x: 100, y: 100 },
        { x: 101, y: 100 },
        { x: 102, y: 100 },
      ]);
      assert.equal(pool.pending, 0);
      assert.equal(pool.failed, false);
      const pending = pool.submit({ ...request, occupied: [], tx: 110 });
      await pool.close();
      assert.equal(await pending, null);
      assert.equal(pool.pending, 0);
      assert.equal(await pool.submit(request), null);
      await pool.close();
    } finally {
      await pool.close();
    }
  },
);
