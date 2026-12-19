import type {
  ExtendedFileSystemDirectoryHandle,
  FsPermissionState,
  PersistedDataDTO,
  WindowWithDirectoryPicker,
} from '@/types';
import { validatePersistedData } from './customWords';

export const LOCAL_STORAGE_KEY = 'zenlang:data:v1';
export const SYNC_FILENAME = 'zenlang-data.json';

const IDB_NAME = 'zenlang-fs';
const IDB_STORE = 'handles';
const IDB_HANDLE_KEY = 'sync-directory';

export function isFileSystemAccessSupported(): boolean {
  if (typeof window === 'undefined') {
    return false;
  }
  const win = window as WindowWithDirectoryPicker;
  return typeof win.showDirectoryPicker === 'function';
}

export function loadFromLocalStorage(): PersistedDataDTO | null {
  if (typeof window === 'undefined' || !window.localStorage) {
    return null;
  }
  try {
    const raw = window.localStorage.getItem(LOCAL_STORAGE_KEY);
    if (!raw) {
      return null;
    }
    const parsed: unknown = JSON.parse(raw);
    return validatePersistedData(parsed);
  } catch {
    return null;
  }
}

export function saveToLocalStorage(data: PersistedDataDTO): void {
  if (typeof window === 'undefined' || !window.localStorage) {
    return;
  }
  try {
    window.localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(data));
  } catch {
    // Ignore quota or storage restriction errors gracefully
  }
}

function openHandleDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }

  return new Promise((resolve) => {
    try {
      const request = indexedDB.open(IDB_NAME, 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function getSavedDirectoryHandle(): Promise<ExtendedFileSystemDirectoryHandle | null> {
  const db = await openHandleDb();
  if (!db) {
    return null;
  }

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const store = tx.objectStore(IDB_STORE);
      const req = store.get(IDB_HANDLE_KEY);
      req.onsuccess = () => {
        const result: unknown = req.result;
        resolve(result ? (result as ExtendedFileSystemDirectoryHandle) : null);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function saveDirectoryHandle(
  handle: ExtendedFileSystemDirectoryHandle,
): Promise<void> {
  const db = await openHandleDb();
  if (!db) {
    return;
  }

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(handle, IDB_HANDLE_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function clearSavedDirectoryHandle(): Promise<void> {
  const db = await openHandleDb();
  if (!db) {
    return;
  }

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).delete(IDB_HANDLE_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function pickLocalDirectory(): Promise<ExtendedFileSystemDirectoryHandle | null> {
  if (!isFileSystemAccessSupported()) {
    return null;
  }
  const win = window as WindowWithDirectoryPicker;
  if (!win.showDirectoryPicker) {
    return null;
  }
  return win.showDirectoryPicker({ id: 'zenlang-sync', mode: 'readwrite' });
}

/**
 * Opens the native OS file dialog directly inside the synced directory handle
 * so the user can inspect the full OS path in the dialog address bar and see `zenlang-data.json`.
 */
export async function revealLocalDirectory(
  handle: ExtendedFileSystemDirectoryHandle,
): Promise<boolean> {
  if (typeof window === 'undefined') {
    return false;
  }
  const win = window as WindowWithDirectoryPicker;

  try {
    if (typeof win.showOpenFilePicker === 'function') {
      await win.showOpenFilePicker({
        startIn: handle,
        types: [
          {
            description: 'ZenLang Data',
            accept: { 'application/json': ['.json'] },
          },
        ],
      });
      return true;
    }

    if (typeof win.showDirectoryPicker === 'function') {
      await win.showDirectoryPicker({
        startIn: handle,
        mode: 'read',
      });
      return true;
    }

    return false;
  } catch (error: unknown) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      return true;
    }
    return false;
  }
}

export async function queryDirectoryPermission(
  handle: ExtendedFileSystemDirectoryHandle,
): Promise<FsPermissionState> {
  if (typeof handle.queryPermission !== 'function') {
    return 'granted';
  }
  return handle.queryPermission({ mode: 'readwrite' });
}

export async function requestDirectoryPermission(
  handle: ExtendedFileSystemDirectoryHandle,
): Promise<FsPermissionState> {
  if (typeof handle.requestPermission !== 'function') {
    return 'granted';
  }
  return handle.requestPermission({ mode: 'readwrite' });
}

export async function readDataFromDirectory(
  handle: ExtendedFileSystemDirectoryHandle,
): Promise<PersistedDataDTO | null> {
  try {
    const fileHandle = await handle.getFileHandle(SYNC_FILENAME, { create: false });
    const file = await fileHandle.getFile();
    const text = await file.text();
    const parsed: unknown = JSON.parse(text);
    return validatePersistedData(parsed);
  } catch {
    return null;
  }
}

export async function writeDataToDirectory(
  handle: ExtendedFileSystemDirectoryHandle,
  data: PersistedDataDTO,
): Promise<void> {
  const fileHandle = await handle.getFileHandle(SYNC_FILENAME, { create: true });
  const writable = await fileHandle.createWritable();
  await writable.write(JSON.stringify(data, null, 2));
  await writable.close();
}
