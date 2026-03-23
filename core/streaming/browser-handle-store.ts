const DB_NAME = 'media-bee-streaming';
const DB_VERSION = 1;
const STORE_NAME = 'browser-handles';

function requestToPromise<T = unknown>(request: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed.'));
  });
}

function transactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error('IndexedDB transaction failed.'));
    transaction.onabort = () => reject(transaction.error ?? new Error('IndexedDB transaction aborted.'));
  });
}

async function openDatabase(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') {
    throw new Error('IndexedDB is not available in this environment.');
  }

  const request = indexedDB.open(DB_NAME, DB_VERSION);
  request.onupgradeneeded = () => {
    const db = request.result;
    if (!db.objectStoreNames.contains(STORE_NAME)) {
      db.createObjectStore(STORE_NAME);
    }
  };

  return requestToPromise(request);
}

export async function loadPersistedDirectoryHandle(storageKey: string): Promise<FileSystemDirectoryHandle | null> {
  const db = await openDatabase();
  try {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const result = await requestToPromise<unknown>(store.get(storageKey));
    await transactionDone(tx);

    if (!result) {
      return null;
    }

    return result as FileSystemDirectoryHandle;
  } finally {
    db.close();
  }
}

export async function persistDirectoryHandle(storageKey: string, handle: FileSystemDirectoryHandle): Promise<void> {
  const db = await openDatabase();
  try {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(handle, storageKey);
    await transactionDone(tx);
  } finally {
    db.close();
  }
}

export async function clearPersistedDirectoryHandle(storageKey: string): Promise<void> {
  const db = await openDatabase();
  try {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(storageKey);
    await transactionDone(tx);
  } finally {
    db.close();
  }
}
