/* import-queue.js — where the screenshot import keeps its work between pages.
   The OCR worker dies with the page, so every file in the dock, what was read
   from it and the player's corrections live in IndexedDB (bh-screen-import, one
   object store keyed by entry id). Every call degrades: with storage blocked
   the queue still works in memory for the current page, and `durable` says so.

   ImportQueue.open() → Promise<queue>
   queue.all() → Promise<entries, oldest first>     queue.put(entry) → Promise
   queue.remove(id) → Promise                        queue.durable → boolean */
(function (root) {
  'use strict';
  var DB = 'bh-screen-import', STORE = 'entries', VERSION = 1;

  function memory() {
    var rows = new Map();
    return {
      durable: false,
      all: function () { return Promise.resolve(Array.from(rows.values()).sort(byAdded)); },
      put: function (entry) { rows.set(entry.id, entry); return Promise.resolve(entry); },
      remove: function (id) { rows.delete(id); return Promise.resolve(); }
    };
  }
  function byAdded(a, b) { return (a.added || 0) - (b.added || 0); }
  function open(name = DB) {
    var idb;
    try { idb = root.indexedDB; } catch (e) { idb = null; }
    if (!idb) return Promise.resolve(memory());
    return new Promise(function (resolve, reject) {
      var req = idb.open(name, VERSION);
      req.onupgradeneeded = function () { if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE, { keyPath: 'id' }); };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error); };
      req.onblocked = function () { reject(new Error('Import storage blocked')); };
    }).then(function (db) {
      const overlays = new Map();
      let durable = true;
      db.onversionchange = () => db.close();
      // Report success only after the transaction has committed. A request can
      // succeed and its transaction still abort, for example at the quota limit.
      function run(mode, operation) {
        return new Promise((resolve, reject) => {
          const tx = db.transaction(STORE, mode);
          const request = operation(tx.objectStore(STORE));
          tx.oncomplete = () => resolve(request.result);
          tx.onabort = () => reject(tx.error || new Error('Import storage transaction aborted'));
        });
      }
      function guard(promise, fallback) {
        return promise.catch(() => { durable = false; return fallback(); });
      }
      return {
        get durable() { return durable; },
        async all() {
          const rows = await guard(run('readonly', store => store.getAll()), () => []);
          return rows.filter(row => !overlays.has(row.id)).concat(Array.from(overlays.values()).filter(Boolean)).sort(byAdded);
        },
        put(entry) {
          return guard(run('readwrite', store => store.put(entry)).then(() => overlays.delete(entry.id)), () => overlays.set(entry.id, entry)).then(() => entry);
        },
        remove(id) {
          return guard(run('readwrite', store => store.delete(id)).then(() => overlays.delete(id)), () => overlays.set(id, null));
        }
      };
    }).catch(function () { return memory(); });
  }

  root.ImportQueue = { open: open, memory: memory };
})(typeof window !== 'undefined' ? window : globalThis);
