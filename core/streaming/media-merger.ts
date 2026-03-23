import {
  Conversion,
  Input,
  MPEG_TS,
  Mp4OutputFormat,
  Output,
  ReadableStreamSource,
  StreamTarget,
  type StreamTargetChunk,
} from 'mediabunny';
import { PipelineError, assertNotAborted, toErrorMessage } from './errors';

export type MergeToFragmentedMp4Options = {
  inputTsStream: ReadableStream<Uint8Array>;
  outputWritable: WritableStream<StreamTargetChunk>;
  inputMaxCacheSizeBytes?: number;
  chunked?: boolean;
  chunkSizeBytes?: number;
  minimumFragmentDurationSec?: number;
  signal?: AbortSignal;
  onProgress?: (progress: number) => void;
};

export class MediaMerger {
  async mergeTsToFragmentedMp4(options: MergeToFragmentedMp4Options): Promise<void> {
    assertNotAborted(options.signal);

    const input = new Input({
      source: new ReadableStreamSource(options.inputTsStream, {
        maxCacheSize: options.inputMaxCacheSizeBytes,
      }),
      formats: [MPEG_TS],
    });

    const output = new Output({
      format: new Mp4OutputFormat({
        fastStart: 'fragmented',
        minimumFragmentDuration: options.minimumFragmentDurationSec,
      }),
      target: new StreamTarget(options.outputWritable, {
        chunked: options.chunked,
        chunkSize: options.chunkSizeBytes,
      }),
    });

    let conversion: Conversion | null = null;
    const abortHandler = () => {
      void conversion?.cancel();
    };

    try {
      conversion = await Conversion.init({ input, output });
      if (!conversion.isValid) {
        throw new PipelineError({
          code: 'MERGE_FAILED',
          classification: 'NON_RETRYABLE',
          module: 'media-merger',
          message: 'Mediabunny conversion is invalid for current input/output configuration.',
          details: {
            discardedTracks: conversion.discardedTracks,
          },
        });
      }

      if (options.onProgress) {
        conversion.onProgress = options.onProgress;
      }

      options.signal?.addEventListener('abort', abortHandler, { once: true });
      await conversion.execute();
      assertNotAborted(options.signal);
    } catch (error) {
      if (error instanceof PipelineError) {
        throw error;
      }

      throw new PipelineError({
        code: 'MERGE_FAILED',
        classification: 'NON_RETRYABLE',
        module: 'media-merger',
        message: `Failed to merge TS stream: ${toErrorMessage(error)}`,
        cause: error,
      });
    } finally {
      options.signal?.removeEventListener('abort', abortHandler);
      await input.dispose();
    }
  }
}
