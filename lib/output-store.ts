import crypto from 'node:crypto';

export interface StoredOutput {
  id: string;
  buffer: Buffer;
  mimeType: 'image/jpeg' | 'image/png';
  filename: string;
  width: number;
  height: number;
  createdAt: number;
}

const MAX_ITEMS = 40;
const TTL_MS = 30 * 60 * 1000;

declare global {
  var __whiteStudioOutputStore: Map<string, StoredOutput> | undefined;
}

function getStore(): Map<string, StoredOutput> {
  if (!globalThis.__whiteStudioOutputStore) {
    globalThis.__whiteStudioOutputStore = new Map<string, StoredOutput>();
  }
  return globalThis.__whiteStudioOutputStore;
}

function pruneExpired(store: Map<string, StoredOutput>) {
  const now = Date.now();
  for (const [key, entry] of store.entries()) {
    if (now - entry.createdAt > TTL_MS) {
      store.delete(key);
    }
  }
  while (store.size > MAX_ITEMS) {
    const oldestKey = store.keys().next().value;
    if (!oldestKey) break;
    store.delete(oldestKey);
  }
}

export function saveOutputToStore(
  buffer: Buffer,
  mimeType: 'image/jpeg' | 'image/png',
  width: number,
  height: number
): StoredOutput {
  const store = getStore();
  pruneExpired(store);
  const id = crypto.randomBytes(12).toString('hex');
  const ext = mimeType === 'image/png' ? 'png' : 'jpg';
  const entry: StoredOutput = {
    id,
    buffer,
    mimeType,
    filename: `whitestudio-${id}.${ext}`,
    width,
    height,
    createdAt: Date.now(),
  };
  store.set(id, entry);
  return entry;
}

export function getOutputFromStore(id: string): StoredOutput | null {
  const store = getStore();
  pruneExpired(store);
  const cleanId = id.replace(/\.(jpg|jpeg|png)$/i, '');
  return store.get(cleanId) ?? null;
}
