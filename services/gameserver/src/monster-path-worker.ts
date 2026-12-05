import { parentPort, workerData } from "node:worker_threads";
import { monsterPath } from "./monster-path.ts";
if (!parentPort || !Array.isArray(workerData?.maps)) throw Error("Missing path worker maps");
const terrain = new Map<number, Uint8Array>(
  workerData.maps.map(([map, buffer]: [number, SharedArrayBuffer]) => [map, new Uint8Array(buffer)]),
);
parentPort.on(
  "message",
  (job: { id: number; map: number; sx: number; sy: number; tx: number; ty: number; occupied: number[] }) => {
    const map = terrain.get(job.map),
      occupied = new Set(job.occupied);
    const path = map
      ? monsterPath(
          { x: job.sx, y: job.sy },
          { x: job.tx, y: job.ty },
          (x, y) => map[y * 256 + x]! > 1 || occupied.has(y * 256 + x),
        )
      : null;
    parentPort!.postMessage({ id: job.id, path });
  },
);
