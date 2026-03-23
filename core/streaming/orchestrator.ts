import { BufferTarget, type Target } from 'mediabunny';
import { PipelineError, assertNotAborted, isPipelineError, toErrorMessage } from './errors';
import { FinalizeStage } from './finalize-stage';
import { parseManifestWithAdapter } from './manifest-adapter';
import { MediaMerger } from './media-merger';
import { MemoryIntermediateStore, type IntermediateArtifactStore } from './output-sink';
import { SegmentFetcher } from './segment-fetcher';
import { SegmentPlanner } from './segment-planner';
import { HlsSegmentDecryptor } from './decryptor';
import type {
  DecryptorOptions,
  ManifestAdapterOptions,
  OrchestratorResult,
  PipelineEvent,
  SegmentFetchRuntimeOptions,
  SegmentFetcherOptions,
  SegmentPlannerOptions,
} from './types';

export type HlsStreamingOrchestratorOptions = {
  requestId?: string;
  manifestUrl: string;
  manifestOptions?: ManifestAdapterOptions;
  plannerOptions?: SegmentPlannerOptions;
  fetcherOptions?: Partial<SegmentFetcherOptions>;
  fetchRuntimeOptions?: Omit<SegmentFetchRuntimeOptions, 'signal'>;
  decryptorOptions?: Partial<DecryptorOptions>;
  mergerOptions?: {
    inputMaxCacheSizeBytes?: number;
    chunked?: boolean;
    chunkSizeBytes?: number;
    minimumFragmentDurationSec?: number;
  };
  finalizeOptions?: {
    finalFastStart?: false | 'reserve' | 'in-memory';
  };
  intermediateStore?: IntermediateArtifactStore;
  finalTarget?: Target;
  signal?: AbortSignal;
  onEvent?: (event: PipelineEvent) => void;
};

function createRequestId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }

  return `req-${Date.now()}-${Math.floor(Math.random() * 1_000_000)}`;
}

function nowMs(): number {
  return Math.round(performance.now());
}

function emitEvent(
  options: HlsStreamingOrchestratorOptions,
  event: Omit<PipelineEvent, 'requestId' | 'timestampMs'> & { requestId: string },
): void {
  options.onEvent?.({
    ...event,
    timestampMs: nowMs(),
  });
}

export class HlsStreamingOrchestrator {
  private readonly planner = new SegmentPlanner();
  private readonly merger = new MediaMerger();
  private readonly finalizer = new FinalizeStage();

  async run(options: HlsStreamingOrchestratorOptions): Promise<OrchestratorResult> {
    const requestId = options.requestId ?? createRequestId();
    const warnings: string[] = [];

    try {
      assertNotAborted(options.signal);
      emitEvent(options, {
        requestId,
        stage: 'manifest_parsing',
        progress: 0,
        message: 'Parsing manifest.',
        canCancel: true,
      });

      const adapterResult = await parseManifestWithAdapter(options.manifestUrl, options.manifestOptions);
      warnings.push(...adapterResult.warnings);

      emitEvent(options, {
        requestId,
        stage: 'segment_planning',
        progress: 0,
        message: 'Building segment execution plan.',
        canCancel: true,
      });

      const segmentPlan = this.planner.plan(adapterResult, options.plannerOptions);
      warnings.push(...segmentPlan.warnings);

      const fetcher = new SegmentFetcher(options.fetcherOptions);
      const decryptor = new HlsSegmentDecryptor(options.decryptorOptions);

      let fetchedBytes = 0;
      const fetchStartedAt = performance.now();

      const fetchedStream = fetcher.createFetchedSegmentStream(segmentPlan, {
        ...options.fetchRuntimeOptions,
        signal: options.signal,
        onSegmentFetched: (segment, index, total) => {
          fetchedBytes += segment.bytes.byteLength;
          const elapsedSec = Math.max(0.001, (performance.now() - fetchStartedAt) / 1000);
          const throughputMbps = (fetchedBytes * 8) / elapsedSec / 1_000_000;

          options.fetchRuntimeOptions?.onSegmentFetched?.(segment, index, total);
          emitEvent(options, {
            requestId,
            stage: 'segment_fetching',
            progress: index / total,
            message: `Fetched segment ${index}/${total}.`,
            throughputMbps,
            retryCount: Math.max(0, segment.attempts - 1),
            canCancel: true,
          });
        },
      });

      let mergedSegmentCount = 0;
      const decryptedStream = decryptor.createDecryptedByteStream(fetchedStream, {
        signal: options.signal,
        onSegmentDecrypted: () => {
          mergedSegmentCount += 1;
          emitEvent(options, {
            requestId,
            stage: 'stream_merging',
            progress: mergedSegmentCount / segmentPlan.jobs.length,
            message: `Decrypted/forwarded segment ${mergedSegmentCount}/${segmentPlan.jobs.length}.`,
            canCancel: true,
          });
        },
      });

      const intermediateStore = options.intermediateStore ?? new MemoryIntermediateStore();
      if (!options.intermediateStore) {
        warnings.push('Using MemoryIntermediateStore. Provide external streaming store for large files.');
      }

      await this.merger.mergeTsToFragmentedMp4({
        inputTsStream: decryptedStream,
        outputWritable: intermediateStore.writable,
        inputMaxCacheSizeBytes: options.mergerOptions?.inputMaxCacheSizeBytes,
        chunked: options.mergerOptions?.chunked,
        chunkSizeBytes: options.mergerOptions?.chunkSizeBytes,
        minimumFragmentDurationSec: options.mergerOptions?.minimumFragmentDurationSec,
        signal: options.signal,
        onProgress: (progress) => {
          emitEvent(options, {
            requestId,
            stage: 'stream_merging',
            progress,
            message: 'Merging TS stream to fragmented MP4.',
            canCancel: true,
          });
        },
      });

      emitEvent(options, {
        requestId,
        stage: 'finalizing_mp4',
        progress: 0,
        message: 'Finalizing standard MP4 from fragmented intermediate.',
        canCancel: true,
      });

      const finalTarget = options.finalTarget ?? new BufferTarget();
      const intermediateSource = await intermediateStore.createSource();
      const finalMimeType = await this.finalizer.finalizeFragmentedMp4ToStandardMp4({
        intermediateSource,
        finalTarget,
        finalFastStart: options.finalizeOptions?.finalFastStart,
        signal: options.signal,
        onProgress: (progress) => {
          emitEvent(options, {
            requestId,
            stage: 'finalizing_mp4',
            progress,
            message: 'Converting fragmented MP4 to standard MP4.',
            canCancel: true,
          });
        },
      });

      emitEvent(options, {
        requestId,
        stage: 'validating',
        progress: 1,
        message: 'Pipeline completed. Validation can start.',
        canCancel: false,
      });

      emitEvent(options, {
        requestId,
        stage: 'completed',
        progress: 1,
        message: 'End-to-end HLS streaming pipeline finished successfully.',
        canCancel: false,
      });

      return {
        requestId,
        manifest: adapterResult.model,
        plan: segmentPlan,
        intermediateBytes: intermediateStore.getSize(),
        warnings,
        finalMimeType,
      };
    } catch (error) {
      const cancelled = options.signal?.aborted === true;
      if (cancelled) {
        emitEvent(options, {
          requestId,
          stage: 'cancelled',
          progress: 1,
          message: 'Pipeline cancelled by caller.',
          canCancel: false,
        });
      } else {
        emitEvent(options, {
          requestId,
          stage: 'failed',
          progress: 1,
          message: isPipelineError(error) ? error.message : toErrorMessage(error),
          canCancel: false,
          metadata: isPipelineError(error)
            ? {
                code: error.code,
                module: error.module,
                classification: error.classification,
              }
            : undefined,
        });
      }

      if (isPipelineError(error)) {
        throw error;
      }

      throw new PipelineError({
        code: cancelled ? 'TASK_CANCELLED' : 'OUTPUT_FAILED',
        classification: cancelled ? 'CANCELLED' : 'NON_RETRYABLE',
        module: 'orchestrator',
        message: toErrorMessage(error),
        cause: error,
      });
    }
  }
}
