import { defineStore } from 'pinia';
import { ref, shallowRef } from 'vue';
import type {
  ExtendedFileSystemDirectoryHandle,
  FolderSyncStatus,
  PersistedDataDTO,
} from '@/types';
import {
  clearSavedDirectoryHandle,
  getSavedDirectoryHandle,
  isFileSystemAccessSupported,
  pickLocalDirectory,
  queryDirectoryPermission,
  readDataFromDirectory,
  requestDirectoryPermission,
  revealLocalDirectory,
  saveDirectoryHandle,
  saveToLocalStorage,
  writeDataToDirectory,
} from '@/utils/storage';

export const useStorageStore = defineStore('storage', () => {
  const isSupported = ref<boolean>(isFileSystemAccessSupported());
  const status = ref<FolderSyncStatus>(isSupported.value ? 'disconnected' : 'unsupported');
  const folderName = ref<string | null>(null);
  const directoryHandle = shallowRef<ExtendedFileSystemDirectoryHandle | null>(null);

  async function initFolderSync(): Promise<PersistedDataDTO | null> {
    isSupported.value = isFileSystemAccessSupported();
    if (!isSupported.value) {
      status.value = 'unsupported';
      return null;
    }

    const savedHandle = await getSavedDirectoryHandle();
    if (!savedHandle) {
      status.value = 'disconnected';
      folderName.value = null;
      directoryHandle.value = null;
      return null;
    }

    directoryHandle.value = savedHandle;
    folderName.value = savedHandle.name;

    try {
      const permission = await queryDirectoryPermission(savedHandle);
      if (permission === 'granted') {
        status.value = 'connected';
        return await readDataFromDirectory(savedHandle);
      }
      if (permission === 'prompt') {
        status.value = 'needs-permission';
        return null;
      }
      status.value = 'disconnected';
      return null;
    } catch {
      status.value = 'needs-permission';
      return null;
    }
  }

  async function chooseFolder(
    fallbackSnapshot: PersistedDataDTO,
  ): Promise<PersistedDataDTO | null> {
    if (!isFileSystemAccessSupported()) {
      status.value = 'unsupported';
      return null;
    }

    try {
      const handle = await pickLocalDirectory();
      if (!handle) {
        return null;
      }
      await saveDirectoryHandle(handle);
      directoryHandle.value = handle;
      folderName.value = handle.name;
      status.value = 'connected';

      const existingOnDisk = await readDataFromDirectory(handle);
      if (existingOnDisk) {
        saveToLocalStorage(existingOnDisk);
        return existingOnDisk;
      }

      await writeDataToDirectory(handle, fallbackSnapshot);
      return null;
    } catch (error: unknown) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        return null;
      }
      status.value = 'error';
      return null;
    }
  }

  async function reconnectFolder(
    fallbackSnapshot: PersistedDataDTO,
  ): Promise<PersistedDataDTO | null> {
    const handle = directoryHandle.value;
    if (!handle) {
      return chooseFolder(fallbackSnapshot);
    }

    try {
      const permission = await requestDirectoryPermission(handle);
      if (permission !== 'granted') {
        status.value = 'needs-permission';
        return null;
      }

      status.value = 'connected';
      const existingOnDisk = await readDataFromDirectory(handle);
      if (existingOnDisk) {
        saveToLocalStorage(existingOnDisk);
        return existingOnDisk;
      }

      await writeDataToDirectory(handle, fallbackSnapshot);
      return null;
    } catch {
      status.value = 'error';
      return null;
    }
  }

  async function revealFolder(): Promise<void> {
    if (!directoryHandle.value) {
      return;
    }
    await revealLocalDirectory(directoryHandle.value);
  }

  async function disconnectFolder(): Promise<void> {
    await clearSavedDirectoryHandle();
    directoryHandle.value = null;
    folderName.value = null;
    status.value = isSupported.value ? 'disconnected' : 'unsupported';
  }

  async function persist(data: PersistedDataDTO): Promise<void> {
    saveToLocalStorage(data);
    if (status.value === 'connected' && directoryHandle.value) {
      try {
        await writeDataToDirectory(directoryHandle.value, data);
      } catch {
        status.value = 'needs-permission';
      }
    }
  }

  return {
    isSupported,
    status,
    folderName,
    initFolderSync,
    chooseFolder,
    reconnectFolder,
    revealFolder,
    disconnectFolder,
    persist,
  };
});
