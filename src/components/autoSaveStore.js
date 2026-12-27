// Autosave storage: IndexedDB primary, localStorage legacy/fallback.
//
// Why: canvas JSON embeds original photos as dataURLs. localStorage quota
// is ~5.24M UTF-16 chars per origin, so a 4-up collage of 1MB photos
// (5.33M base64 chars) already fails. IndexedDB quota is disk-based
// (hundreds of MB+), so large canvases save fine.
//
// Record shape (same as the legacy localStorage value): { savedAt, json }.
// All operations run through one promise queue in call order, so a clear
// can never be overtaken by an earlier in-flight save resurrecting data,
// and migration never deletes the legacy copy before the IDB write is
// confirmed complete.

const DB_NAME = 'kuaitu-autosave';
const STORE_NAME = 'canvas';
const RECORD_KEY = 'current';
// beforeunload sync backup cap: safely under the localStorage quota even
// with other kuaitu-* keys present.
const SYNC_BACKUP_MAX_CHARS = 2 * 1024 * 1024;

export function isValidRecord(record) {
  return !!(
    record &&
    typeof record === 'object' &&
    Number.isFinite(record.savedAt) &&
    record.json &&
    Array.isArray(record.json.objects)
  );
}

// Cheap canvas fingerprint for the autosave dirty gate: walking primitive
// props + sampled long strings costs ~ms, versus getJson()+stringify+hash
// of a multi-MB dataURL JSON (50-100ms) on every after:render. Any field
// the panels mutate programmatically (they only renderAll, no
// object:modified) still changes a primitive prop or extension value here.
const sampleString = (s) =>
  s.length <= 256
    ? s
    : `${s.length}:${s.slice(0, 64)}:${s.slice(s.length >> 1, (s.length >> 1) + 64)}:${s.slice(
        -64
      )}`;

const shrinkValue = (value, depth) => {
  if (typeof value === 'string') return sampleString(value);
  if (!value || typeof value !== 'object' || depth > 4) return value;
  if (Array.isArray(value)) return value.map((v) => shrinkValue(v, depth + 1));
  const out = {};
  Object.keys(value).forEach((k) => {
    const v = value[k];
    if (typeof v !== 'function') out[k] = shrinkValue(v, depth + 1);
  });
  return out;
};

export function fingerprintCanvas(objects, stash, extra = '') {
  const parts = [String(extra || '')];
  const seen = new Set();
  const walk = (list) => {
    (list || []).forEach((o) => {
      if (!o || seen.has(o)) return;
      seen.add(o);
      const prim = {};
      Object.keys(o).forEach((k) => {
        const v = o[k];
        if (v === null || ['string', 'number', 'boolean'].includes(typeof v)) {
          prim[k] = typeof v === 'string' ? sampleString(v) : v;
        }
      });
      parts.push(JSON.stringify(prim));
      if (o.extension) parts.push(JSON.stringify(shrinkValue(o.extension, 0)));
      if (o.clipPath) parts.push(`clip:${o.clipPath.id || o.clipPath.type || ''}`);
      if (o.shadow) parts.push(JSON.stringify(shrinkValue(o.shadow, 0)));
      if (o.fill && typeof o.fill === 'object') parts.push(JSON.stringify(shrinkValue(o.fill, 0)));
      if (typeof o.getObjects === 'function') walk(o.getObjects());
    });
  };
  walk(objects);
  (stash || []).forEach((entry) => {
    const src = entry?.object?.src || '';
    parts.push(`stash:${entry?.object?.id || ''}:${sampleString(String(src))}`);
  });
  const text = parts.join('|');
  let hash = 0;
  for (let i = 0; i < text.length; i += 1) hash = (hash * 31 + text.charCodeAt(i)) | 0;
  return `${text.length}:${hash}`;
}

export function createAutoSaveStore(options = {}) {
  const idb = options.indexedDB !== undefined ? options.indexedDB : window.indexedDB;
  const ls = options.localStorage !== undefined ? options.localStorage : window.localStorage;
  const legacyKey = options.legacyKey || 'kuaitu-autosave-canvas';
  let dbPromise = null;
  let queue = Promise.resolve();

  const enqueue = (op) => {
    const run = queue.then(op, op);
    // Keep the chain alive after failures without swallowing op's error.
    queue = run.then(
      () => undefined,
      () => undefined
    );
    return run;
  };

  const openDb = () => {
    if (!idb) return Promise.reject(new Error('IndexedDB unavailable'));
    if (!dbPromise) {
      dbPromise = new Promise((resolve, reject) => {
        const req = idb.open(DB_NAME, 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(STORE_NAME)) db.createObjectStore(STORE_NAME);
        };
        req.onsuccess = () => {
          const db = req.result;
          db.onversionchange = () => {
            db.close();
            dbPromise = null;
          };
          resolve(db);
        };
        req.onerror = () => {
          dbPromise = null;
          reject(req.error || new Error('IndexedDB open failed'));
        };
        req.onblocked = () => {
          dbPromise = null;
          reject(new Error('IndexedDB blocked'));
        };
      });
    }
    return dbPromise;
  };

  // Resolve only on transaction complete: a put request succeeding is not
  // yet durable, and callers delete the legacy copy based on this.
  const idbOp = async (mode, run) => {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, mode);
      const req = run(tx.objectStore(STORE_NAME));
      let result;
      if (req) {
        req.onsuccess = () => {
          result = req.result;
        };
        req.onerror = () => reject(req.error || new Error('IndexedDB request failed'));
      }
      tx.oncomplete = () => resolve(result);
      tx.onerror = () => reject(tx.error || new Error('IndexedDB transaction failed'));
      tx.onabort = () => reject(tx.error || new Error('IndexedDB transaction aborted'));
    });
  };

  const readLegacy = () => {
    try {
      const raw = ls.getItem(legacyKey);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return isValidRecord(parsed) ? parsed : null;
    } catch (e) {
      void e;
      return null;
    }
  };

  // Free the legacy copy only when it is not newer than the record we just
  // durably stored: a beforeunload backup or another tab may have written
  // a newer fallback after our save started.
  const removeLegacyIfNotNewer = (savedAt) => {
    try {
      const legacy = readLegacy();
      if (!legacy || legacy.savedAt <= savedAt) ls.removeItem(legacyKey);
    } catch (e) {
      void e;
    }
  };

  const save = (record) =>
    enqueue(async () => {
      try {
        await idbOp('readwrite', (store) => store.put(record, RECORD_KEY));
        removeLegacyIfNotNewer(record.savedAt);
        return 'indexeddb';
      } catch (idbError) {
        void idbError;
        // Fallback: may throw QuotaExceededError, caller surfaces it.
        ls.setItem(legacyKey, JSON.stringify(record));
        return 'localstorage';
      }
    });

  const load = () =>
    enqueue(async () => {
      let fromIdb = null;
      try {
        const value = await idbOp('readonly', (store) => store.get(RECORD_KEY));
        if (isValidRecord(value)) fromIdb = value;
      } catch (e) {
        void e;
      }
      const legacy = readLegacy();
      if (fromIdb && (!legacy || fromIdb.savedAt >= legacy.savedAt)) {
        removeLegacyIfNotNewer(fromIdb.savedAt);
        return { record: fromIdb, source: 'indexeddb' };
      }
      if (legacy) {
        // Migrate: delete the legacy copy only after the IDB write is
        // confirmed; on failure keep it as the working fallback.
        try {
          await idbOp('readwrite', (store) => store.put(legacy, RECORD_KEY));
          removeLegacyIfNotNewer(legacy.savedAt);
          return { record: legacy, source: 'migrated' };
        } catch (e) {
          void e;
          return { record: legacy, source: 'localstorage' };
        }
      }
      return null;
    });

  const clear = () =>
    enqueue(async () => {
      let idbError = null;
      try {
        await idbOp('readwrite', (store) => store.delete(RECORD_KEY));
      } catch (e) {
        idbError = e;
      }
      try {
        ls.removeItem(legacyKey);
      } catch (e) {
        void e;
      }
      if (idbError) throw idbError;
    });

  // Synchronous last-resort backup for beforeunload, where an async IDB
  // write may not finish. Only when small enough for localStorage.
  const saveSyncBackup = (record) => {
    try {
      const text = JSON.stringify(record);
      if (text.length > SYNC_BACKUP_MAX_CHARS) return false;
      ls.setItem(legacyKey, text);
      return true;
    } catch (e) {
      void e;
      return false;
    }
  };

  return { save, load, clear, saveSyncBackup };
}
