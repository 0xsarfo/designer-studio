// The session lives in IndexedDB: pictures make it far bigger than localStorage allows.
const DB = 'studio', STORE = 'kv';

function open(): Promise<IDBDatabase> {
  return new Promise((ok, fail) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => ok(r.result);
    r.onerror = () => fail(r.error);
  });
}

export async function load<T>(key: string): Promise<T | undefined> {
  const db = await open();
  return new Promise((ok, fail) => {
    const r = db.transaction(STORE).objectStore(STORE).get(key);
    r.onsuccess = () => ok(r.result as T | undefined);
    r.onerror = () => fail(r.error);
  });
}

export async function save(key: string, value: unknown) {
  const db = await open();
  return new Promise<void>((ok, fail) => {
    const t = db.transaction(STORE, 'readwrite');
    t.objectStore(STORE).put(value, key);
    t.oncomplete = () => ok();
    t.onerror = () => fail(t.error);
  });
}

export async function remove(key: string) {
  const db = await open();
  return new Promise<void>(ok => { const t = db.transaction(STORE, 'readwrite'); t.objectStore(STORE).delete(key); t.oncomplete = () => ok(); });
}
