import type { ItemStack } from '../items/inventory';

/**
 * Saved worlds, kept in the browser's IndexedDB. A world is a small record (seed, player,
 * inventory, time of day, furnaces) plus the chunks the player changed: everything else is
 * regenerated from the seed, so saves stay small.
 */
export interface FurnaceSave {
  key: string;
  slots: (ItemStack | null)[];
  burnLeft: number;
  burnTotal: number;
  progress: number;
}

export interface WorldMeta {
  id: string;
  name: string;
  seed: string;
  mode: 'survival' | 'creative';
  created: number;
  lastPlayed: number;
  player?: { x: number; y: number; z: number; yaw: number; pitch: number; flying: boolean };
  vitals?: { health: number; hunger: number; saturation: number; air: number };
  inventory?: (ItemStack | null)[];
  selected?: number;
  dayTime?: number;
  furnaces?: FurnaceSave[];
}

const DB_NAME = 'blockwild';
const WORLDS = 'worlds';
const CHUNKS = 'chunks';

let dbPromise: Promise<IDBDatabase> | null = null;

function db(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      if (!('indexedDB' in globalThis)) return reject(new Error('This browser cannot save worlds (no IndexedDB).'));
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const d = req.result;
        if (!d.objectStoreNames.contains(WORLDS)) d.createObjectStore(WORLDS, { keyPath: 'id' });
        if (!d.objectStoreNames.contains(CHUNKS)) d.createObjectStore(CHUNKS);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error ?? new Error('Could not open the save database.'));
    });
  }
  return dbPromise;
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Saving failed.'));
    tx.onabort = () => reject(tx.error ?? new Error('Saving was interrupted.'));
  });
}

function chunkRange(worldId: string): IDBKeyRange {
  return IDBKeyRange.bound(`${worldId}|`, `${worldId}|￿`);
}

export function newWorldId(): string {
  return `${Date.now().toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`;
}

/** All saved worlds, most recently played first. */
export async function listWorlds(): Promise<WorldMeta[]> {
  const d = await db();
  const tx = d.transaction(WORLDS, 'readonly');
  const req = tx.objectStore(WORLDS).getAll();
  await done(tx);
  return (req.result as WorldMeta[]).sort((a, b) => b.lastPlayed - a.lastPlayed);
}

/** Save a world's record and any changed chunks, in one transaction (all or nothing). */
export async function saveWorld(meta: WorldMeta, chunks: [string, Uint8Array][]): Promise<void> {
  const d = await db();
  const tx = d.transaction([WORLDS, CHUNKS], 'readwrite');
  tx.objectStore(WORLDS).put(meta);
  const store = tx.objectStore(CHUNKS);
  for (const [key, blocks] of chunks) store.put(blocks, `${meta.id}|${key}`);
  await done(tx);
}

/** Every saved chunk of a world, by chunk key ("cx,cz"). */
export async function loadChunks(worldId: string): Promise<Map<string, Uint8Array>> {
  const d = await db();
  const tx = d.transaction(CHUNKS, 'readonly');
  const store = tx.objectStore(CHUNKS);
  const keysReq = store.getAllKeys(chunkRange(worldId));
  const valuesReq = store.getAll(chunkRange(worldId));
  await done(tx);
  const out = new Map<string, Uint8Array>();
  (keysReq.result as string[]).forEach((k, i) => out.set(k.slice(worldId.length + 1), valuesReq.result[i] as Uint8Array));
  return out;
}

export async function deleteWorld(worldId: string): Promise<void> {
  const d = await db();
  const tx = d.transaction([WORLDS, CHUNKS], 'readwrite');
  tx.objectStore(WORLDS).delete(worldId);
  tx.objectStore(CHUNKS).delete(chunkRange(worldId));
  await done(tx);
}
