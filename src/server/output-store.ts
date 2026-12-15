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

const outputStore = new Map<string, StoredOutput>();

function pruneExpired() {
  const now = Date.now();
  for (const [key, entry] of outputStore.entries()) {
    if (now - entry.createdAt > TTL_MS) {
      outputStore.delete(key);
    }
  }
  while (outputStore.size > MAX_ITEMS) {
    const oldestKey = outputStore.keys().next().value;
    if (!oldestKey) break;
    outputStore.delete(oldestKey);
  }
}

export function saveOutputToStore(
  buffer: Buffer,
  mimeType: 'image/jpeg' | 'image/png',
  width: number,
  height: number
): StoredOutput {
  pruneExpired();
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
  outputStore.set(id, entry);
  return entry;
}

export function getOutputFromStore(id: string): StoredOutput | null {
  pruneExpired();
  const cleanId = id
    .replace(/^whitestudio-/i, '')
    .replace(/\.(jpg|jpeg|png)$/i, '');
  return outputStore.get(cleanId) ?? null;
}
