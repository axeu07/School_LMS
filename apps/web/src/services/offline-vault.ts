"use client";

/**
 * Encrypted storage on this device (IndexedDB). The AES key is made here and
 * can't be exported, so the stored records can't be read as plain files.
 * Without a secure page or storage, everything here does nothing and the app
 * works online only.
 */
type Table = "views" | "changes";
type Stored = {
  id: string;
  owner: string;
  savedAt: number;
  iv: Uint8Array<ArrayBuffer>;
  data: ArrayBuffer;
};
export type Kept<T> = {
  id: string;
  owner: string;
  savedAt: number;
  value: T;
};

const name = "lessonbox-offline";
let opened: Promise<{ db: IDBDatabase; key: CryptoKey } | null> | null = null;

const done = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
/** Resolves once the write is really on the device. */
const written = (transaction: IDBTransaction) =>
  new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });

async function open() {
  if (typeof indexedDB === "undefined" || !globalThis.crypto?.subtle)
    return null;
  try {
    const request = indexedDB.open(name, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore("keys");
      request.result.createObjectStore("views", { keyPath: "id" });
      request.result.createObjectStore("changes", { keyPath: "id" });
    };
    const db = await done(request);
    db.onversionchange = () => {
      db.close();
      opened = null;
    };
    const fresh = await crypto.subtle.generateKey(
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"],
    );
    // Two tabs opening at once must agree on one key: the first one wins.
    const transaction = db.transaction("keys", "readwrite");
    const keys = transaction.objectStore("keys");
    let key = (await done(keys.get("main"))) as CryptoKey | undefined;
    if (!key) {
      keys.put(fresh, "main");
      key = fresh;
    }
    await written(transaction);
    return { db, key };
  } catch {
    return null;
  }
}
const vault = () => (opened ??= open());

export const canStore = async () => !!(await vault());

/** Saves a value; false when this device can't keep it. */
export async function keep(
  table: Table,
  id: string,
  owner: string,
  value: unknown,
) {
  const at = await vault();
  if (!at) return false;
  try {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const data = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv },
      at.key,
      new TextEncoder().encode(JSON.stringify(value)),
    );
    const transaction = at.db.transaction(table, "readwrite");
    transaction
      .objectStore(table)
      .put({ id, owner, savedAt: Date.now(), iv, data } satisfies Stored);
    await written(transaction);
    return true;
  } catch {
    // Storage full or blocked.
    return false;
  }
}

async function reveal<T>(key: CryptoKey, row: Stored): Promise<Kept<T>> {
  const text = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: row.iv },
    key,
    row.data,
  );
  return {
    id: row.id,
    owner: row.owner,
    savedAt: row.savedAt,
    value: JSON.parse(new TextDecoder().decode(text)) as T,
  };
}

export async function find<T>(table: Table, id: string) {
  const at = await vault();
  if (!at) return null;
  try {
    const row = (await done(
      at.db.transaction(table).objectStore(table).get(id),
    )) as Stored | undefined;
    return row ? await reveal<T>(at.key, row) : null;
  } catch {
    return null;
  }
}

export async function list<T>(table: Table): Promise<Kept<T>[]> {
  const at = await vault();
  if (!at) return [];
  try {
    const rows = (await done(
      at.db.transaction(table).objectStore(table).getAll(),
    )) as Stored[];
    return await Promise.all(rows.map((row) => reveal<T>(at.key, row)));
  } catch {
    return [];
  }
}

/** Deletes the rows `matches` accepts (all of them by default). */
export async function forget(
  table: Table,
  matches: (row: { id: string; owner: string; savedAt: number }) => boolean =
    () => true,
) {
  const at = await vault();
  if (!at) return;
  try {
    const transaction = at.db.transaction(table, "readwrite");
    const store = transaction.objectStore(table);
    for (const row of (await done(store.getAll())) as Stored[])
      if (matches(row)) store.delete(row.id);
    await written(transaction);
  } catch {
    // Nothing more can be done: the browser refused.
  }
}
