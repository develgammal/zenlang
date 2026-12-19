import type { UserSettingsDTO } from './settings';
import type { CardStateMap, GlobalSessionStateDTO } from './srs';
import type { VocabEntryDTO } from './vocab';

export interface PersistedDataDTO {
  version: 1;
  updatedAt: number;
  settings: UserSettingsDTO;
  session: GlobalSessionStateDTO;
  cards: CardStateMap;
  customWords: VocabEntryDTO[];
}

export type FolderSyncStatus =
  'unsupported' | 'disconnected' | 'needs-permission' | 'connected' | 'error';

export type FsPermissionState = 'granted' | 'denied' | 'prompt';

export interface FsPermissionDescriptor {
  mode: 'read' | 'readwrite';
}

export interface ExtendedFileSystemDirectoryHandle extends FileSystemDirectoryHandle {
  queryPermission?: (descriptor?: FsPermissionDescriptor) => Promise<FsPermissionState>;
  requestPermission?: (descriptor?: FsPermissionDescriptor) => Promise<FsPermissionState>;
}

export interface WindowWithDirectoryPicker extends Window {
  showDirectoryPicker?: (options?: {
    id?: string;
    mode?: 'read' | 'readwrite';
    startIn?: ExtendedFileSystemDirectoryHandle | string;
  }) => Promise<ExtendedFileSystemDirectoryHandle>;
  showOpenFilePicker?: (options?: {
    id?: string;
    multiple?: boolean;
    startIn?: ExtendedFileSystemDirectoryHandle | string;
    types?: Array<{
      description?: string;
      accept: Record<string, string[]>;
    }>;
  }) => Promise<FileSystemFileHandle[]>;
}
