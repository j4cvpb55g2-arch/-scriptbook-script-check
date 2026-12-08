const storeName = 'ratios';

export function createRatioStore(pathname) {
  const name = 'scriptbook:koma-camera:v1:' + pathname;
  let connection;
  let closed = false;

  function open() {
    if (closed) return Promise.reject(new Error('Ratio storage is closed'));
    if (connection) return connection;
    const opening = new Promise((resolve, reject) => {
      const request = indexedDB.open(name, 1);
      request.onupgradeneeded = () => request.result.createObjectStore(storeName);
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const database = request.result;
        database.onversionchange = () => {
          database.close();
          if (connection === opening) connection = undefined;
        };
        resolve(database);
      };
    });
    connection = opening;
    void opening.catch(() => {
      if (connection === opening) connection = undefined;
    });
    return opening;
  }

  async function run(mode, operation) {
    const database = await open();
    return new Promise((resolve, reject) => {
      const transaction = database.transaction(storeName, mode);
      const request = operation(transaction.objectStore(storeName));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = () => reject(transaction.error);
    });
  }

  async function disconnect() {
    const active = connection;
    connection = undefined;
    if (active) {
      const database = await active.catch(() => undefined);
      database?.close();
    }
  }

  return {
    read(pageId, panel) {
      return run('readonly', store => store.get([pageId, panel]));
    },
    write(pageId, panel, ratio) {
      return run('readwrite', store => store.put(ratio, [pageId, panel]));
    },
    async erase() {
      await disconnect();
      return new Promise((resolve, reject) => {
        const request = indexedDB.deleteDatabase(name);
        request.onsuccess = () => resolve();
        request.onerror = () => reject(request.error);
        request.onblocked = () => reject(new Error('Ratio database is open in another tab'));
      });
    },
    close() {
      closed = true;
      return disconnect();
    },
  };
}
