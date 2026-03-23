import { PipelineError, assertNotAborted, toErrorMessage } from './errors';
import type { DecryptorOptions, FetchedSegment, RetryPolicy } from './types';
import { DEFAULT_RETRY_POLICY } from './types';

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) {
    return Promise.resolve();
  }

  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);

    const onAbort = () => {
      clearTimeout(timer);
      reject(
        new PipelineError({
          code: 'TASK_CANCELLED',
          classification: 'CANCELLED',
          module: 'decryptor',
          message: 'Decryptor retry sleep was cancelled.',
        }),
      );
    };

    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function retryDelay(policy: RetryPolicy, attempt: number): number {
  const exponential = policy.baseBackoffMs * 2 ** Math.max(0, attempt - 1);
  return Math.min(policy.maxBackoffMs, exponential);
}

function toMergedSignal(primary?: AbortSignal, secondary?: AbortSignal): AbortSignal | undefined {
  if (!primary) {
    return secondary;
  }

  if (!secondary) {
    return primary;
  }

  const controller = new AbortController();
  const abort = (reason?: unknown) => {
    if (!controller.signal.aborted) {
      controller.abort(reason);
    }
  };

  primary.addEventListener('abort', () => abort(primary.reason), { once: true });
  secondary.addEventListener('abort', () => abort(secondary.reason), { once: true });
  return controller.signal;
}

function normalizeFetchFn(candidate?: typeof fetch): typeof fetch {
  const resolved = candidate ?? globalThis.fetch;
  return ((input: RequestInfo | URL, init?: RequestInit) =>
    Reflect.apply(resolved as unknown as (...args: unknown[]) => Promise<Response>, globalThis, [input, init])) as typeof fetch;
}

function parseHexString(hex: string): Uint8Array {
  const normalized = hex.trim().replace(/^0x/i, '').replace(/[^a-fA-F0-9]/g, '').toLowerCase();
  if (normalized.length === 0 || normalized.length % 2 !== 0) {
    throw new PipelineError({
      code: 'DECRYPT_FAILED',
      classification: 'NON_RETRYABLE',
      module: 'decryptor',
      message: `Invalid IV/key hex string: ${hex}`,
    });
  }

  const out = new Uint8Array(normalized.length / 2);
  for (let i = 0; i < normalized.length; i += 2) {
    out[i / 2] = Number.parseInt(normalized.slice(i, i + 2), 16);
  }

  return out;
}

function toArrayBufferBacked(view: Uint8Array): Uint8Array<ArrayBuffer> {
  const copied = new Uint8Array(view.byteLength);
  copied.set(view);
  return copied;
}

function deriveIvFromSequence(sequence: number | null): Uint8Array {
  const iv = new Uint8Array(16);
  const value = BigInt(Math.max(0, sequence ?? 0));
  const view = new DataView(iv.buffer);
  const hi = Number((value >> 32n) & 0xffffffffn);
  const lo = Number(value & 0xffffffffn);
  view.setUint32(8, hi, false);
  view.setUint32(12, lo, false);
  return iv;
}

export class HlsSegmentDecryptor {
  private readonly fetchFn: typeof fetch;
  private readonly retryPolicy: RetryPolicy;
  private readonly requestInit?: RequestInit;
  private readonly keyCache = new Map<string, CryptoKey>();

  constructor(options: Partial<DecryptorOptions> = {}) {
    this.fetchFn = normalizeFetchFn(options.fetchFn);
    this.retryPolicy = options.retry ?? DEFAULT_RETRY_POLICY;
    this.requestInit = options.requestInit;
  }

  private async fetchKeyWithRetry(keyUri: string, signal?: AbortSignal): Promise<Uint8Array> {
    let attempt = 0;
    let lastError: unknown = null;

    while (attempt < this.retryPolicy.maxAttempts) {
      assertNotAborted(signal);
      attempt += 1;

      try {
        const response = await this.fetchFn(keyUri, {
          ...this.requestInit,
          signal,
        });

        if (!response.ok) {
          throw new PipelineError({
            code: 'DECRYPT_FAILED',
            classification: response.status === 429 || response.status >= 500 ? 'RETRYABLE' : 'NON_RETRYABLE',
            module: 'decryptor',
            message: `Failed to load AES key: ${response.status} ${response.statusText}`,
            details: {
              keyUri,
              status: response.status,
            },
          });
        }

        const bytes = new Uint8Array(await response.arrayBuffer());
        if (bytes.byteLength !== 16) {
          throw new PipelineError({
            code: 'DECRYPT_FAILED',
            classification: 'NON_RETRYABLE',
            module: 'decryptor',
            message: `AES-128 key length must be 16 bytes, got ${bytes.byteLength}.`,
            details: { keyUri },
          });
        }

        return bytes;
      } catch (error) {
        lastError = error;
        const pipelineError =
          error instanceof PipelineError
            ? error
            : new PipelineError({
                code: 'DECRYPT_FAILED',
                classification: 'RETRYABLE',
                module: 'decryptor',
                message: toErrorMessage(error),
                cause: error,
                details: { keyUri },
              });

        if (pipelineError.classification !== 'RETRYABLE' || attempt >= this.retryPolicy.maxAttempts) {
          throw pipelineError;
        }

        await sleep(retryDelay(this.retryPolicy, attempt), signal);
      }
    }

    throw new PipelineError({
      code: 'DECRYPT_FAILED',
      classification: 'RETRYABLE',
      module: 'decryptor',
      message: 'AES key retry loop exhausted.',
      cause: lastError,
      details: { keyUri },
    });
  }

  private async getCachedKey(keyUri: string, signal?: AbortSignal): Promise<CryptoKey> {
    const cached = this.keyCache.get(keyUri);
    if (cached) {
      return cached;
    }

    const keyBytes = await this.fetchKeyWithRetry(keyUri, signal);
    const cryptoKey = await crypto.subtle.importKey('raw', toArrayBufferBacked(keyBytes), { name: 'AES-CBC' }, false, ['decrypt']);
    this.keyCache.set(keyUri, cryptoKey);
    return cryptoKey;
  }

  async decryptFetchedSegment(segment: FetchedSegment, signal?: AbortSignal): Promise<FetchedSegment> {
    assertNotAborted(signal);

    if (!segment.job.encryption.isEncrypted || segment.job.encryption.method === 'none') {
      return segment;
    }

    const method = segment.job.encryption.method;
    if (method !== 'aes-128') {
      throw new PipelineError({
        code: 'ENCRYPTION_METHOD_UNSUPPORTED',
        classification: 'NON_RETRYABLE',
        module: 'decryptor',
        message: `Encryption method ${method} is not supported in this iteration.`,
        details: {
          jobId: segment.job.jobId,
          method,
        },
      });
    }

    const keyUri = segment.job.encryption.keyUri;
    if (!keyUri) {
      throw new PipelineError({
        code: 'DECRYPT_FAILED',
        classification: 'NON_RETRYABLE',
        module: 'decryptor',
        message: 'AES-128 segment is missing key URI.',
        details: {
          jobId: segment.job.jobId,
        },
      });
    }

    if (segment.bytes.byteLength % 16 !== 0) {
      throw new PipelineError({
        code: 'DECRYPT_FAILED',
        classification: 'NON_RETRYABLE',
        module: 'decryptor',
        message: 'AES-CBC segment size must be a multiple of 16 bytes.',
        details: {
          jobId: segment.job.jobId,
          size: segment.bytes.byteLength,
        },
      });
    }

    const key = await this.getCachedKey(keyUri, signal);
    const iv = segment.job.encryption.iv ? parseHexString(segment.job.encryption.iv) : deriveIvFromSequence(segment.job.mediaSequence ?? segment.job.order);
    if (iv.byteLength !== 16) {
      throw new PipelineError({
        code: 'DECRYPT_FAILED',
        classification: 'NON_RETRYABLE',
        module: 'decryptor',
        message: `IV length must be 16 bytes, got ${iv.byteLength}.`,
        details: {
          jobId: segment.job.jobId,
        },
      });
    }

    const plain = await crypto.subtle.decrypt({ name: 'AES-CBC', iv: toArrayBufferBacked(iv) }, key, toArrayBufferBacked(segment.bytes));
    return {
      ...segment,
      bytes: new Uint8Array(plain),
      decrypted: true,
    };
  }

  createDecryptedByteStream(
    fetchedStream: ReadableStream<FetchedSegment>,
    options: {
      signal?: AbortSignal;
      onSegmentDecrypted?: (segment: FetchedSegment, index: number) => void;
    } = {},
  ): ReadableStream<Uint8Array> {
    const localAbort = new AbortController();
    const signal = toMergedSignal(options.signal, localAbort.signal);
    const reader = fetchedStream.getReader();

    let index = 0;
    return new ReadableStream<Uint8Array>({
      pull: async (controller) => {
        assertNotAborted(signal);
        const { value, done } = await reader.read();
        if (done) {
          controller.close();
          return;
        }

        const decrypted = await this.decryptFetchedSegment(value, signal);
        options.onSegmentDecrypted?.(decrypted, index);
        index += 1;
        controller.enqueue(decrypted.bytes);
      },
      cancel: async (reason) => {
        localAbort.abort(reason);
        await reader.cancel(reason);
      },
    });
  }
}




