import { PipelineError, assertNotAborted, toErrorMessage } from './errors';
import type {
  FetchedSegment,
  RetryPolicy,
  SegmentCheckpoint,
  SegmentFetchRuntimeOptions,
  SegmentFetcherOptions,
  SegmentJob,
  SegmentPlan,
} from './types';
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
          module: 'segment-fetcher',
          message: 'Segment fetch sleep was cancelled.',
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

function isRetryableStatus(status: number): boolean {
  return status === 408 || status === 429 || status >= 500;
}

function mergeHeaders(base: HeadersInit | undefined, byteRange: SegmentJob['byteRange']): Headers {
  const headers = new Headers(base);
  if (byteRange) {
    headers.set('Range', `bytes=${byteRange.start}-${byteRange.end}`);
  }

  return headers;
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

export class SegmentFetcher {
  private readonly fetchFn: typeof fetch;
  private readonly retryPolicy: RetryPolicy;
  private readonly concurrency: number;
  private readonly requestInit?: RequestInit;

  constructor(options: Partial<SegmentFetcherOptions> = {}) {
    this.fetchFn = normalizeFetchFn(options.fetchFn);
    this.retryPolicy = options.retry ?? DEFAULT_RETRY_POLICY;
    this.concurrency = Math.max(1, options.concurrency ?? 6);
    this.requestInit = options.requestInit;
  }

  private async fetchOnce(job: SegmentJob, signal?: AbortSignal): Promise<Uint8Array> {
    const requestInit: RequestInit = {
      ...this.requestInit,
      headers: mergeHeaders(this.requestInit?.headers, job.byteRange),
      signal,
    };

    const response = await this.fetchFn(job.url, requestInit);
    if (!response.ok) {
      throw new PipelineError({
        code: 'FETCH_FAILED',
        classification: isRetryableStatus(response.status) ? 'RETRYABLE' : 'NON_RETRYABLE',
        module: 'segment-fetcher',
        message: `Fetch segment failed: ${response.status} ${response.statusText}`,
        details: {
          url: job.url,
          status: response.status,
          jobId: job.jobId,
        },
      });
    }

    const data = new Uint8Array(await response.arrayBuffer());
    if (data.byteLength === 0) {
      throw new PipelineError({
        code: 'FETCH_FAILED',
        classification: 'RETRYABLE',
        module: 'segment-fetcher',
        message: 'Fetched segment is empty.',
        details: {
          url: job.url,
          jobId: job.jobId,
        },
      });
    }

    return data;
  }

  private async fetchWithRetry(job: SegmentJob, signal?: AbortSignal): Promise<FetchedSegment> {
    const startedAt = performance.now();
    let attempt = 0;
    let lastError: unknown = null;

    while (attempt < this.retryPolicy.maxAttempts) {
      assertNotAborted(signal);
      attempt += 1;

      try {
        const bytes = await this.fetchOnce(job, signal);
        return {
          job,
          bytes,
          fetchedAtMs: Date.now(),
          elapsedMs: Math.round(performance.now() - startedAt),
          attempts: attempt,
          decrypted: false,
        };
      } catch (error) {
        lastError = error;
        const pipelineError =
          error instanceof PipelineError
            ? error
            : new PipelineError({
                code: 'FETCH_FAILED',
                classification: 'RETRYABLE',
                module: 'segment-fetcher',
                message: toErrorMessage(error),
                cause: error,
              });

        if (pipelineError.classification !== 'RETRYABLE' || attempt >= this.retryPolicy.maxAttempts) {
          throw new PipelineError({
            code: 'FETCH_FAILED',
            classification: pipelineError.classification,
            module: 'segment-fetcher',
            message: `Failed to fetch segment after ${attempt} attempt(s): ${pipelineError.message}`,
            cause: pipelineError,
            details: {
              jobId: job.jobId,
              url: job.url,
            },
          });
        }

        await sleep(retryDelay(this.retryPolicy, attempt), signal);
      }
    }

    throw new PipelineError({
      code: 'FETCH_FAILED',
      classification: 'RETRYABLE',
      module: 'segment-fetcher',
      message: 'Failed to fetch segment: retry loop exhausted.',
      cause: lastError,
      details: {
        jobId: job.jobId,
        url: job.url,
      },
    });
  }

  createFetchedSegmentStream(plan: SegmentPlan, runtimeOptions: SegmentFetchRuntimeOptions = {}): ReadableStream<FetchedSegment> {
    const abortController = new AbortController();
    const signal = toMergedSignal(runtimeOptions.signal, abortController.signal);
    const jobs = plan.jobs;

    const checkpointBySegmentRef = new Map<string, SegmentCheckpoint>();
    for (const checkpoint of plan.checkpoints) {
      checkpointBySegmentRef.set(checkpoint.segmentRef, checkpoint);
    }

    let nextLaunchIndex = 0;
    let nextEmitIndex = 0;
    const inFlight = new Map<number, Promise<FetchedSegment>>();

    const ensurePrefetch = () => {
      while (inFlight.size < this.concurrency && nextLaunchIndex < jobs.length) {
        const index = nextLaunchIndex;
        nextLaunchIndex += 1;
        inFlight.set(index, this.fetchWithRetry(jobs[index], signal));
      }
    };

    return new ReadableStream<FetchedSegment>({
      start: () => {
        ensurePrefetch();
      },
      pull: async (controller) => {
        assertNotAborted(signal);

        if (nextEmitIndex >= jobs.length) {
          controller.close();
          return;
        }

        ensurePrefetch();
        const task = inFlight.get(nextEmitIndex);
        if (!task) {
          throw new PipelineError({
            code: 'FETCH_FAILED',
            classification: 'NON_RETRYABLE',
            module: 'segment-fetcher',
            message: `Missing in-flight task for index ${nextEmitIndex}.`,
          });
        }

        const fetched = await task;
        inFlight.delete(nextEmitIndex);
        nextEmitIndex += 1;

        runtimeOptions.onSegmentFetched?.(fetched, nextEmitIndex, jobs.length);
        const checkpoint = checkpointBySegmentRef.get(fetched.job.segmentRef);
        if (checkpoint) {
          runtimeOptions.onCheckpoint?.(checkpoint);
        }

        controller.enqueue(fetched);
        ensurePrefetch();

        if (nextEmitIndex >= jobs.length) {
          controller.close();
        }
      },
      cancel: (reason) => {
        abortController.abort(reason);
      },
    });
  }
}


