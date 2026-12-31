/**
 * Session-scoped bounded LRU caches for repo code chunks, document pages,
 * and document page preview blob URLs.
 *
 * Cleared on sign-out so shared browsers never leak across accounts, and
 * evicted whenever a document is deleted/retried or a repo is re-indexed/removed.
 */

const MAX_CHUNKS = 80;
const MAX_DOC_PAGES = 60;
const MAX_DOC_IMAGES = 24;

const chunkCache = new Map();
const docPageCache = new Map();
const docImageCache = new Map();
const docImageInflight = new Map();

function touchLru(map, key, value, maxSize, onEvict = null) {
  if (map.has(key)) {
    map.delete(key);
  }
  map.set(key, value);
  while (map.size > maxSize) {
    const oldestKey = map.keys().next().value;
    const oldestVal = map.get(oldestKey);
    map.delete(oldestKey);
    onEvict?.(oldestVal, oldestKey);
  }
}

export function getCachedChunk(repoId, chunkId) {
  const key = `${repoId}:${chunkId}`;
  if (!chunkCache.has(key)) return null;
  const val = chunkCache.get(key);
  touchLru(chunkCache, key, val, MAX_CHUNKS);
  return val;
}

export function setCachedChunk(repoId, chunkId, chunk) {
  if (!chunk) return;
  touchLru(chunkCache, `${repoId}:${chunkId}`, chunk, MAX_CHUNKS);
}

export function evictRepoChunkCache(repoId) {
  const prefix = `${repoId}:`;
  for (const key of chunkCache.keys()) {
    if (key.startsWith(prefix)) chunkCache.delete(key);
  }
}

export function getCachedDocPage(docId, pageNumber) {
  const key = `${docId}:${pageNumber}`;
  if (!docPageCache.has(key)) return null;
  const val = docPageCache.get(key);
  touchLru(docPageCache, key, val, MAX_DOC_PAGES);
  return val;
}

export function setCachedDocPage(docId, pageNumber, page) {
  if (!page) return;
  touchLru(docPageCache, `${docId}:${pageNumber}`, page, MAX_DOC_PAGES);
}

export function getCachedDocImageUrl(docId, pageNumber) {
  const key = `${docId}:${pageNumber}`;
  if (!docImageCache.has(key)) return "";
  const url = docImageCache.get(key);
  touchLru(docImageCache, key, url, MAX_DOC_IMAGES, (evictedUrl) => {
    if (evictedUrl) URL.revokeObjectURL(evictedUrl);
  });
  return url;
}

export function getOrFetchDocImageUrl(docId, pageNumber, fetcher) {
  const cached = getCachedDocImageUrl(docId, pageNumber);
  if (cached) return Promise.resolve(cached);

  const key = `${docId}:${pageNumber}`;
  const inflight = docImageInflight.get(key);
  if (inflight) return inflight;

  const promise = Promise.resolve()
    .then(fetcher)
    .then((blob) => {
      const url = URL.createObjectURL(blob);
      touchLru(docImageCache, key, url, MAX_DOC_IMAGES, (evictedUrl) => {
        if (evictedUrl) URL.revokeObjectURL(evictedUrl);
      });
      return url;
    })
    .finally(() => {
      docImageInflight.delete(key);
    });

  docImageInflight.set(key, promise);
  return promise;
}

export function evictDocumentCache(docId) {
  const prefix = `${docId}:`;
  for (const key of docPageCache.keys()) {
    if (key.startsWith(prefix)) docPageCache.delete(key);
  }
  for (const [key, url] of docImageCache.entries()) {
    if (key.startsWith(prefix)) {
      docImageCache.delete(key);
      if (url) URL.revokeObjectURL(url);
    }
  }
  for (const key of docImageInflight.keys()) {
    if (key.startsWith(prefix)) docImageInflight.delete(key);
  }
}

export function clearSessionResourceCaches() {
  chunkCache.clear();
  docPageCache.clear();
  for (const url of docImageCache.values()) {
    if (url) URL.revokeObjectURL(url);
  }
  docImageCache.clear();
  docImageInflight.clear();
}
