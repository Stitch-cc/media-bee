import type { ByteRange, EncryptionMethod, ParsedManifestModel, RenditionOptionView } from '../manifest';

export type PipelineStage =
  | 'manifest_parsing'
  | 'segment_planning'
  | 'segment_fetching'
  | 'stream_merging'
  | 'finalizing_mp4'
  | 'validating'
  | 'completed'
  | 'failed'
  | 'cancelled';

export type ErrorClassification = 'RETRYABLE' | 'NON_RETRYABLE' | 'CANCELLED';

export type PipelineModuleName =
  | 'manifest-adapter'
  | 'segment-planner'
  | 'segment-fetcher'
  | 'decryptor'
  | 'media-merger'
  | 'finalize-stage'
  | 'output-sink'
  | 'orchestrator';

export type PipelineEvent = {
  requestId: string;
  stage: PipelineStage;
  progress: number;
  message: string;
  timestampMs: number;
  throughputMbps?: number;
  etaSec?: number;
  retryCount?: number;
  canCancel: boolean;
  metadata?: Record<string, unknown>;
};

export type SegmentEncryptionContext = {
  isEncrypted: boolean;
  method: EncryptionMethod;
  keyRef: string | null;
  keyUri: string | null;
  iv: string | null;
  kid: string | null;
  pssh: string | null;
  drmSystem: string | null;
};

export type AdaptedSegment = {
  segmentRef: string;
  trackRef: string;
  kind: 'init' | 'media';
  order: number;
  mediaSequence: number | null;
  url: string;
  durationSec: number | null;
  byteRange: ByteRange | null;
  discontinuity: boolean;
  programDateTime: string | null;
  encryption: SegmentEncryptionContext;
  dependsOn: string[];
};

export type ManifestAdapterOptions = {
  includeRaw?: boolean;
  preferredRenditionId?: string;
};

export type ManifestAdapterResult = {
  model: ParsedManifestModel;
  selectedRendition: RenditionOptionView;
  selectedTrackRefs: string[];
  adaptedSegmentsByTrackRef: Map<string, AdaptedSegment[]>;
  warnings: string[];
};

export type SegmentPlannerOptions = {
  preferredTrackRef?: string;
  plannerWindowSegments?: number;
  allowMultiTrack?: boolean;
};

export type SegmentJob = {
  jobId: string;
  segmentRef: string;
  trackRef: string;
  kind: 'init' | 'media';
  order: number;
  mediaSequence: number | null;
  url: string;
  durationSec: number | null;
  byteRange: ByteRange | null;
  discontinuity: boolean;
  programDateTime: string | null;
  encryption: SegmentEncryptionContext;
  dependsOn: string[];
  priorityHint: number;
};

export type SegmentCheckpoint = {
  checkpointId: string;
  jobRef: string;
  segmentRef: string;
  order: number;
  mediaSequence: number | null;
};

export type SegmentPlan = {
  manifestUrl: string;
  isLive: boolean;
  selectedTrackRef: string;
  jobs: SegmentJob[];
  checkpoints: SegmentCheckpoint[];
  warnings: string[];
};

export type RetryPolicy = {
  maxAttempts: number;
  baseBackoffMs: number;
  maxBackoffMs: number;
};

export type StreamingProfile = {
  outputMode: 'fmp4-intermediate-mp4-final';
  fetch: {
    globalConcurrency: number;
    perTrackConcurrency: number;
    retry: RetryPolicy;
  };
  input: {
    source: 'ReadableStreamSource' | 'UrlSource';
    maxCacheSizeBytes: number;
    plannerWindowSegments: number;
  };
  output: {
    chunked: boolean;
    chunkSizeBytes: number;
    fastStart: 'fragmented';
    minimumFragmentDurationSec: number;
  };
};

export type StreamingTaskOptions = {
  timeoutMs: number;
  retry: RetryPolicy;
  signal?: AbortSignal;
  concurrency: {
    global: number;
    perTrack: number;
  };
};

export type MemoryBudgetPolicy = {
  softLimitMB: number;
  hardLimitMB: number;
  actionsOnSoftLimit: Array<'reduceConcurrency' | 'reduceWindow' | 'increaseChunkInterval'>;
  actionsOnHardLimit: Array<'pauseFetch' | 'flushAndDrain' | 'abortTask'>;
};

export type FinalizePlan = {
  enabled: true;
  intermediateFormat: 'fmp4';
  finalFormat: 'mp4';
  finalFastStart: false | 'reserve' | 'in-memory';
  fallbackWhenFinalizeFails: 'keep_fmp4_with_notice' | 'abort';
};

export type FetchedSegment = {
  job: SegmentJob;
  bytes: Uint8Array;
  fetchedAtMs: number;
  elapsedMs: number;
  attempts: number;
  decrypted: boolean;
};

export type SegmentFetcherOptions = {
  retry: RetryPolicy;
  concurrency: number;
  requestInit?: RequestInit;
  fetchFn?: typeof fetch;
};

export type SegmentFetchRuntimeOptions = {
  signal?: AbortSignal;
  onSegmentFetched?: (segment: FetchedSegment, index: number, total: number) => void;
  onCheckpoint?: (checkpoint: SegmentCheckpoint) => void;
};

export type DecryptorOptions = {
  retry: RetryPolicy;
  requestInit?: RequestInit;
  fetchFn?: typeof fetch;
};

export type OrchestratorResult = {
  requestId: string;
  manifest: ParsedManifestModel;
  plan: SegmentPlan;
  intermediateBytes: number;
  warnings: string[];
  finalMimeType: string;
};

export const DEFAULT_RETRY_POLICY: RetryPolicy = {
  maxAttempts: 5,
  baseBackoffMs: 500,
  maxBackoffMs: 8_000,
};

export const DEFAULT_STREAMING_PROFILE: StreamingProfile = {
  outputMode: 'fmp4-intermediate-mp4-final',
  fetch: {
    globalConcurrency: 6,
    perTrackConcurrency: 3,
    retry: DEFAULT_RETRY_POLICY,
  },
  input: {
    source: 'ReadableStreamSource',
    maxCacheSizeBytes: 16 * 1024 * 1024,
    plannerWindowSegments: 24,
  },
  output: {
    chunked: true,
    chunkSizeBytes: 16 * 1024 * 1024,
    fastStart: 'fragmented',
    minimumFragmentDurationSec: 1,
  },
};
