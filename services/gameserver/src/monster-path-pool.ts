import { Worker } from "node:worker_threads";
import type { PathCell } from "./monster-path.ts";
export interface MonsterPathRequest {
  readonly map: number;
  readonly sx: number;
  readonly sy: number;
  readonly tx: number;
  readonly ty: number;
  readonly occupied: readonly number[];
}
interface Job {
  id: number;
  request: MonsterPathRequest;
  resolve: (path: readonly PathCell[] | null) => void;
  timer: ReturnType<typeof setTimeout>;
}
/** Workers own only immutable terrain/path snapshots. The world owns all actors.
 * Bounded queue, deadline, explicit shutdown and fail-closed worker failure. */
export class MonsterPathPool {
  private readonly threads: { worker: Worker; busy: number | null }[] = [];
  private readonly jobs = new Map<number, Job>();
  private readonly queue: number[] = [];
  private nextId = 0;
  private stopping = false;
  private closing: Promise<void> | undefined;
  failed = false;
  readonly capacity: number;
  constructor(maps: ReadonlyMap<number, Buffer>, workers = 2, capacity = 128) {
    if (
      !Number.isInteger(workers) ||
      workers < 1 ||
      workers > 4 ||
      !Number.isInteger(capacity) ||
      capacity < 1 ||
      capacity > 1024
    )
      throw Error("Invalid path pool limits");
    this.capacity = capacity;
    const shared = [...maps].map(([map, bytes]) => {
      if (bytes.length !== 65536) throw Error("Invalid path terrain");
      const buffer = new SharedArrayBuffer(65536);
      new Uint8Array(buffer).set(bytes);
      return [map, buffer];
    });
    for (let i = 0; i < workers; i++) {
      const worker = new Worker(new URL("./monster-path-worker.ts", import.meta.url), {
          workerData: { maps: shared },
          execArgv: [],
        }),
        slot = { worker, busy: null as number | null };
      worker.unref();
      this.threads.push(slot);
      worker.on("message", (reply: { id: number; path: PathCell[] | null }) => {
        if (reply?.id !== slot.busy) {
          this.fail();
          return;
        }
        slot.busy = null;
        slot.worker.unref();
        const job = this.jobs.get(reply.id);
        if (job) {
          clearTimeout(job.timer);
          this.jobs.delete(reply.id);
          job.resolve(reply.path);
        }
        this.dispatch();
      });
      worker.on("error", () => this.fail());
      worker.on("exit", () => {
        if (!this.stopping) this.fail();
      });
    }
  }
  get pending() {
    return this.jobs.size;
  }
  submit(request: MonsterPathRequest): Promise<readonly PathCell[] | null> {
    if (this.stopping || this.failed || this.jobs.size >= this.capacity) return Promise.resolve(null);
    if (
      !Number.isInteger(request.map) ||
      request.map < 0 ||
      request.map > 255 ||
      [request.sx, request.sy, request.tx, request.ty].some((n) => !Number.isInteger(n) || n < 0 || n > 255) ||
      request.occupied.length > 4200 ||
      request.occupied.some((n) => !Number.isInteger(n) || n < 0 || n > 65535)
    )
      return Promise.reject(Error("Invalid path request"));
    const id = ++this.nextId;
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        if (this.jobs.has(id)) this.fail();
      }, 5000);
      timer.unref();
      this.jobs.set(id, { id, request: { ...request, occupied: [...request.occupied] }, resolve, timer });
      this.queue.push(id);
      this.dispatch();
    });
  }
  private dispatch() {
    if (this.stopping || this.failed) return;
    for (const slot of this.threads)
      if (slot.busy === null) {
        while (this.queue.length) {
          const id = this.queue.shift()!,
            job = this.jobs.get(id);
          if (!job) continue;
          slot.busy = id;
          slot.worker.ref();
          slot.worker.postMessage({ id, ...job.request });
          break;
        }
      }
  }
  private fail() {
    if (this.stopping || this.failed) return;
    this.failed = true;
    void this.close();
  }
  close(): Promise<void> {
    if (this.closing) return this.closing;
    this.stopping = true;
    for (const job of this.jobs.values()) {
      clearTimeout(job.timer);
      job.resolve(null);
    }
    this.jobs.clear();
    this.queue.length = 0;
    this.closing = Promise.all(this.threads.map(({ worker }) => worker.terminate())).then(() => {});
    return this.closing;
  }
}
