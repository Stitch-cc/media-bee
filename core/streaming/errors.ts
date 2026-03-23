import type { ErrorClassification, PipelineModuleName } from './types';

export type PipelineErrorCode =
  | 'INVALID_MANIFEST'
  | 'UNSUPPORTED_PROTOCOL'
  | 'UNSUPPORTED_TRACK_LAYOUT'
  | 'EMPTY_SEGMENT_PLAN'
  | 'FETCH_FAILED'
  | 'DECRYPT_FAILED'
  | 'ENCRYPTION_METHOD_UNSUPPORTED'
  | 'MERGE_FAILED'
  | 'FINALIZE_FAILED'
  | 'OUTPUT_FAILED'
  | 'TASK_CANCELLED';

export class PipelineError extends Error {
  readonly code: PipelineErrorCode;
  readonly classification: ErrorClassification;
  readonly module: PipelineModuleName;
  readonly details?: Record<string, unknown>;

  constructor(params: {
    code: PipelineErrorCode;
    classification: ErrorClassification;
    module: PipelineModuleName;
    message: string;
    cause?: unknown;
    details?: Record<string, unknown>;
  }) {
    super(params.message, params.cause !== undefined ? { cause: params.cause } : undefined);
    this.name = 'PipelineError';
    this.code = params.code;
    this.classification = params.classification;
    this.module = params.module;
    this.details = params.details;
  }
}

export function toErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }

  return String(error);
}

export function assertNotAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new PipelineError({
      code: 'TASK_CANCELLED',
      classification: 'CANCELLED',
      module: 'orchestrator',
      message: 'Task was cancelled.',
      details: {
        reason: signal.reason,
      },
    });
  }
}

export function isPipelineError(error: unknown): error is PipelineError {
  return error instanceof PipelineError;
}
