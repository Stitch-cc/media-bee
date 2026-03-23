import { PipelineError } from './errors';
import {
  clearPersistedDirectoryHandle,
  loadPersistedDirectoryHandle,
  persistDirectoryHandle,
} from './browser-handle-store';
import { createFileSystemChunkWritable } from './output-sink';
import type { StreamTargetChunk } from 'mediabunny';

export type BrowserSavePermission = 'granted' | 'prompt' | 'denied' | 'unsupported';

export type BrowserSaveSinkStatus = {
  supported: boolean;
  platform: 'chromium' | 'firefox-todo' | 'unsupported';
  hasHandle: boolean;
  permission: BrowserSavePermission;
};

export type BrowserSaveTaskMeta = {
  requestId: string;
  suggestedFileName?: string;
};

export type BrowserSaveTaskWriter = {
  fileName: string;
  writable: WritableStream<StreamTargetChunk>;
};

export type BrowserSaveSink = {
  ensureDirectory(): Promise<void>;
  createTaskWriter(meta: BrowserSaveTaskMeta): Promise<BrowserSaveTaskWriter>;
  getStatus(): Promise<BrowserSaveSinkStatus>;
  forgetDirectory(): Promise<void>;
};

export type BrowserSaveSinkOptions = {
  storageKey?: string;
  fileNameFactory?: (meta: BrowserSaveTaskMeta) => string;
};

const DEFAULT_STORAGE_KEY = 'chromium-persistent-directory-handle-v1';
type HandlePermissionState = 'granted' | 'prompt' | 'denied';
type ReadWritePermissionDescriptor = { mode: 'readwrite' };
type PermissionCapableDirectoryHandle = FileSystemDirectoryHandle & {
  queryPermission?: (descriptor?: ReadWritePermissionDescriptor) => Promise<HandlePermissionState>;
  requestPermission?: (descriptor?: ReadWritePermissionDescriptor) => Promise<HandlePermissionState>;
};

function getPlatform(): BrowserSaveSinkStatus['platform'] {
  const userAgent = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const hasPicker =
    typeof window !== 'undefined' &&
    typeof (window as Window & { showDirectoryPicker?: unknown }).showDirectoryPicker === 'function';

  if (hasPicker) {
    return 'chromium';
  }

  if (/Firefox/i.test(userAgent)) {
    return 'firefox-todo';
  }

  return 'unsupported';
}

function normalizeFileName(input: string | undefined, requestId: string): string {
  const fallback = `media-bee-${requestId}.mp4`;
  const candidate = (input ?? fallback).trim();
  if (!candidate) {
    return fallback;
  }

  const sanitized = candidate.replace(/[\\/:*?"<>|]/g, '-').replace(/\s+/g, ' ').trim();
  if (!sanitized) {
    return fallback;
  }

  if (/\.mp4$/i.test(sanitized)) {
    return sanitized;
  }

  return `${sanitized}.mp4`;
}

async function queryPermission(handle: FileSystemDirectoryHandle): Promise<BrowserSavePermission> {
  const candidate = handle as PermissionCapableDirectoryHandle;
  if (typeof candidate.queryPermission !== 'function') {
    return 'unsupported';
  }

  const query = await candidate.queryPermission({ mode: 'readwrite' });
  if (query === 'granted' || query === 'prompt' || query === 'denied') {
    return query;
  }

  return 'unsupported';
}

async function requestPermission(handle: FileSystemDirectoryHandle): Promise<BrowserSavePermission> {
  const candidate = handle as PermissionCapableDirectoryHandle;
  if (typeof candidate.requestPermission !== 'function') {
    return 'unsupported';
  }

  const permission = await candidate.requestPermission({ mode: 'readwrite' });
  if (permission === 'granted' || permission === 'prompt' || permission === 'denied') {
    return permission;
  }

  return 'unsupported';
}

class ChromiumPersistentDirectorySaveSink implements BrowserSaveSink {
  private readonly storageKey: string;
  private readonly fileNameFactory?: (meta: BrowserSaveTaskMeta) => string;
  private directoryHandle: FileSystemDirectoryHandle | null = null;
  private loaded = false;

  constructor(options: BrowserSaveSinkOptions = {}) {
    this.storageKey = options.storageKey ?? DEFAULT_STORAGE_KEY;
    this.fileNameFactory = options.fileNameFactory;
  }

  private async ensureLoaded(): Promise<void> {
    if (this.loaded) {
      return;
    }

    this.loaded = true;
    try {
      this.directoryHandle = await loadPersistedDirectoryHandle(this.storageKey);
    } catch {
      this.directoryHandle = null;
    }
  }

  private async requestNewDirectory(): Promise<FileSystemDirectoryHandle> {
    const picker = (window as Window & { showDirectoryPicker?: () => Promise<FileSystemDirectoryHandle> }).showDirectoryPicker;
    if (!picker) {
      throw new PipelineError({
        code: 'OUTPUT_FAILED',
        classification: 'NON_RETRYABLE',
        module: 'output-sink',
        message: 'showDirectoryPicker is not available in this browser.',
        details: {
          reason: 'directory_handle_missing',
        },
      });
    }

    const handle = await picker();
    const permission = await requestPermission(handle);
    if (permission !== 'granted') {
      throw new PipelineError({
        code: 'OUTPUT_FAILED',
        classification: 'NON_RETRYABLE',
        module: 'output-sink',
        message: 'Directory permission was not granted.',
        details: {
          reason: 'directory_permission_denied',
          permission,
        },
      });
    }

    await persistDirectoryHandle(this.storageKey, handle);
    this.directoryHandle = handle;
    return handle;
  }

  async ensureDirectory(): Promise<void> {
    await this.ensureLoaded();

    if (!this.directoryHandle) {
      await this.requestNewDirectory();
      return;
    }

    const permission = await queryPermission(this.directoryHandle);
    if (permission === 'granted') {
      return;
    }

    const requested = await requestPermission(this.directoryHandle);
    if (requested === 'granted') {
      return;
    }

    // If old handle is denied, ask user to pick a new one.
    await this.requestNewDirectory();
  }

  async createTaskWriter(meta: BrowserSaveTaskMeta): Promise<BrowserSaveTaskWriter> {
    await this.ensureDirectory();

    if (!this.directoryHandle) {
      throw new PipelineError({
        code: 'OUTPUT_FAILED',
        classification: 'NON_RETRYABLE',
        module: 'output-sink',
        message: 'Directory handle is unavailable after ensureDirectory.',
        details: {
          reason: 'directory_handle_missing',
        },
      });
    }

    const fileName = normalizeFileName(this.fileNameFactory ? this.fileNameFactory(meta) : meta.suggestedFileName, meta.requestId);
    const fileHandle = await this.directoryHandle.getFileHandle(fileName, { create: true });
    const writable = await fileHandle.createWritable({ keepExistingData: false });

    return {
      fileName,
      writable: createFileSystemChunkWritable(writable),
    };
  }

  async getStatus(): Promise<BrowserSaveSinkStatus> {
    await this.ensureLoaded();

    const platform = getPlatform();
    if (platform !== 'chromium') {
      return {
        supported: false,
        platform,
        hasHandle: false,
        permission: 'unsupported',
      };
    }

    if (!this.directoryHandle) {
      return {
        supported: true,
        platform,
        hasHandle: false,
        permission: 'prompt',
      };
    }

    const permission = await queryPermission(this.directoryHandle);
    return {
      supported: true,
      platform,
      hasHandle: true,
      permission,
    };
  }

  async forgetDirectory(): Promise<void> {
    this.directoryHandle = null;
    this.loaded = true;
    await clearPersistedDirectoryHandle(this.storageKey);
  }
}

class UnsupportedBrowserSaveSink implements BrowserSaveSink {
  constructor(private readonly platform: BrowserSaveSinkStatus['platform']) {}

  async ensureDirectory(): Promise<void> {
    throw new PipelineError({
      code: 'OUTPUT_FAILED',
      classification: 'NON_RETRYABLE',
      module: 'output-sink',
      message: `Browser save sink is not supported on ${this.platform}.`,
      details: {
        reason: 'unsupported_platform',
      },
    });
  }

  async createTaskWriter(_meta: BrowserSaveTaskMeta): Promise<BrowserSaveTaskWriter> {
    throw new PipelineError({
      code: 'OUTPUT_FAILED',
      classification: 'NON_RETRYABLE',
      module: 'output-sink',
      message: `Browser save sink is not supported on ${this.platform}.`,
      details: {
        reason: 'unsupported_platform',
      },
    });
  }

  async getStatus(): Promise<BrowserSaveSinkStatus> {
    return {
      supported: false,
      platform: this.platform,
      hasHandle: false,
      permission: 'unsupported',
    };
  }

  async forgetDirectory(): Promise<void> {
    // no-op
  }
}

export function createBrowserSaveSink(options: BrowserSaveSinkOptions = {}): BrowserSaveSink {
  const platform = getPlatform();
  if (platform !== 'chromium') {
    return new UnsupportedBrowserSaveSink(platform);
  }

  return new ChromiumPersistentDirectorySaveSink(options);
}
