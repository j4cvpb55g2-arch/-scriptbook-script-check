const storeName = 'models';

function openDatabase(create) {
  const name = 'scriptbook:koma-overlays:v1:' + new URL('./', document.baseURI).pathname;
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name, 1);
    let missing = false;
    request.onupgradeneeded = () => {
      if (!create) {
        missing = true;
        request.transaction.abort();
        return;
      }
      const store = request.result.createObjectStore(storeName, { keyPath: ['pageId', 'panel'] });
      store.createIndex('byPage', 'pageId');
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => missing ? resolve() : reject(request.error);
  });
}

async function transact(mode, create, operation, signal) {
  if (signal?.aborted) return;
  const db = await openDatabase(create);
  if (!db) return;
  try {
    if (signal?.aborted) return;
    return await new Promise((resolve, reject) => {
      const transaction = db.transaction(storeName, mode);
      let result;
      const abort = () => {
        try { transaction.abort(); } catch (error) {
          if (error.name !== 'InvalidStateError') throw error;
        }
      };
      signal?.addEventListener('abort', abort, { once: true });
      transaction.oncomplete = () => {
        signal?.removeEventListener('abort', abort);
        resolve(result);
      };
      transaction.onabort = () => {
        signal?.removeEventListener('abort', abort);
        if (signal?.aborted) resolve();
        else reject(transaction.error);
      };
      operation(transaction.objectStore(storeName), value => { result = value; });
    });
  } finally {
    db.close();
  }
}

export async function readOverlays(pageId) {
  const entries = await transact('readonly', false, (store, done) => {
    const request = store.index('byPage').getAll(pageId);
    request.onsuccess = () => done(request.result);
  });
  return entries ?? [];
}

export async function saveOverlay(capture, stillCurrent, editingId, signal, blend) {
  if (!stillCurrent()) return false;
  const committed = await transact('readwrite', !editingId, (store, done) => {
    const reading = store.get([capture.pageId, capture.panel]);
    reading.onsuccess = () => {
      if (!stillCurrent()) return;
      const previous = reading.result;
      const sameImage = previous?.imageHash === capture.imageHash;
      // A stale editor may not overwrite a replacement or bring a deleted model back.
      if (editingId && (!sameImage || previous.id !== editingId)) return;
      const appearance = editingId || (sameImage && previous.opacity > 0) ? previous : undefined;
      store.put({
        ...capture,
        id: crypto.randomUUID(),
        opacity: blend?.opacity ?? appearance?.opacity ?? 100,
        panelOpacity: blend?.panelOpacity ?? appearance?.panelOpacity ?? 100,
        hidden: editingId ? previous.hidden : false,
        ...(capture.outsidePng ? { breakout: Boolean(sameImage && previous.breakout) } : {}),
      });
      done(true);
    };
  }, signal);
  return Boolean(committed);
}

export async function editOverlay(record, patch, { stillCurrent = () => true, signal } = {}) {
  const key = [record.pageId, record.panel];
  return Boolean(await transact('readwrite', false, (store, done) => {
    const reading = store.get(key);
    reading.onsuccess = () => {
      const current = reading.result;
      if (current?.id !== record.id || !stillCurrent()) return;
      if (patch) store.put({ ...current, ...patch });
      else store.delete(key);
      done(true);
    };
  }, signal));
}
