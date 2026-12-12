import type { WorkerRequest, WorkerResponse } from '../workers/protocol';

type Pending = { resolve: (r: WorkerResponse) => void; worker: number; urgent: boolean };
/** A request without its id (the pool assigns one). Distributes over the union of request types. */
type Job = WorkerRequest extends infer R ? (R extends unknown ? Omit<R, 'id'> : never) : never;

/**
 * A few background workers sharing world jobs; each job goes to the least busy one. One extra
 * worker is kept free for urgent jobs (re-meshing after a block edit), so edits show up within a
 * frame or two even while the world is streaming in.
 */
export class WorkerPool {
  private readonly workers: Worker[] = [];
  private readonly busy: number[] = [];
  private readonly pending = new Map<number, Pending>();
  private nextId = 1;
  private readonly streaming: number;
  private urgentCount = 0;

  constructor(size: number) {
    this.streaming = size;
    for (let i = 0; i <= size; i++) {
      const w = new Worker(new URL('../workers/worldWorker.ts', import.meta.url), { type: 'module' });
      w.onmessage = (e: MessageEvent<WorkerResponse>) => this.finish(e.data);
      w.onerror = (e) => console.error('World worker error:', e.message);
      this.workers.push(w);
      this.busy.push(0);
    }
  }

  /** Ordinary jobs sent but not finished yet. */
  get inFlight(): number {
    return this.pending.size - this.urgentCount;
  }

  /** Workers for ordinary jobs. */
  get size(): number {
    return this.streaming;
  }

  run(job: Job, transfer: Transferable[] = [], urgent = false): Promise<WorkerResponse> {
    const id = this.nextId++;
    let worker = this.streaming;
    if (!urgent) {
      worker = 0;
      for (let i = 1; i < this.streaming; i++) if (this.busy[i] < this.busy[worker]) worker = i;
    } else this.urgentCount++;
    this.busy[worker]++;
    return new Promise((resolve) => {
      this.pending.set(id, { resolve, worker, urgent });
      this.workers[worker].postMessage({ ...job, id } as WorkerRequest, transfer);
    });
  }

  private finish(r: WorkerResponse) {
    const p = this.pending.get(r.id);
    if (!p) return;
    this.pending.delete(r.id);
    this.busy[p.worker]--;
    if (p.urgent) this.urgentCount--;
    p.resolve(r);
  }
}
