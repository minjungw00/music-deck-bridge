'use strict';
// Firefox has no storage.local.setAccessLevel. Keep all private state in
// IndexedDB under the extension origin, outside the content script's origin.
(function (root) {
  function create(indexedDB) {
    const ready = new Promise((resolve, reject) => {
      const open = indexedDB.open('music-deck-bridge', 1);
      open.onupgradeneeded = () => open.result.createObjectStore('settings');
      open.onerror = () => reject(open.error);
      open.onsuccess = () => resolve(open.result);
    });
    async function transact(mode, operation) {
      const db = await ready;
      return new Promise((resolve, reject) => {
        const tx = db.transaction('settings', mode);
        tx.onabort = () => reject(tx.error || Error('Storage transaction aborted'));
        const request = operation(tx.objectStore('settings'));
        tx.oncomplete = () => resolve(request?.result);
      });
    }
    return {
      ready: ready.then(() => undefined),
      async get(key) { return { [key]: await transact('readonly', store => store.get(key)) }; },
      set(values) {
        return transact('readwrite', store => {
          for (const [key, value] of Object.entries(values)) store.put(value, key);
        });
      },
      remove(key) { return transact('readwrite', store => store.delete(key)); },
    };
  }
  root.MusicDeckFirefoxStorage = { create };
})(globalThis);
