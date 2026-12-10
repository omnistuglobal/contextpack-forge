// Small read-through cache in Forge KVS, so re-opening a panel does not re-run every search.

import { kvs } from '@forge/kvs';

const PREFIX = 'contextpack:v1:';
const TTL_MS = 10 * 60 * 1000;

export async function cached(key, producer, ttlMs = TTL_MS) {
  const storageKey = `${PREFIX}${key}`;
  try {
    const hit = await kvs.get(storageKey);
    if (hit && hit.at && Date.now() - hit.at < ttlMs) return { value: hit.value, cached: true };
  } catch (error) {
    // A cache miss must never break the feature.
    console.warn('cache read failed', error.message);
  }
  const value = await producer();
  try {
    await kvs.set(storageKey, { at: Date.now(), value });
  } catch (error) {
    console.warn('cache write failed', error.message);
  }
  return { value, cached: false };
}

export async function invalidate(key) {
  try {
    await kvs.delete(`${PREFIX}${key}`);
  } catch (error) {
    console.warn('cache delete failed', error.message);
  }
}
