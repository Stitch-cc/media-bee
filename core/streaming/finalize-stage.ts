import {
  Conversion,
  Input,
  MP4,
  Mp4OutputFormat,
  Output,
  type Source,
  type Target,
} from 'mediabunny';
import { PipelineError, assertNotAborted, toErrorMessage } from './errors';

export type FinalizeToStandardMp4Options = {
  intermediateSource: Source;
  finalTarget: Target;
  finalFastStart?: false | 'reserve' | 'in-memory';
  signal?: AbortSignal;
  onProgress?: (progress: number) => void;
};

export class FinalizeStage {
  async finalizeFragmentedMp4ToStandardMp4(options: FinalizeToStandardMp4Options): Promise<string> {
    assertNotAborted(options.signal);

    const input = new Input({
      source: options.intermediateSource,
      formats: [MP4],
    });

    const output = new Output({
      format: new Mp4OutputFormat({
        fastStart: options.finalFastStart ?? false,
      }),
      target: options.finalTarget,
    });

    let conversion: Conversion | null = null;
    const abortHandler = () => {
      void conversion?.cancel();
    };

    try {
      conversion = await Conversion.init({ input, output });
      if (!conversion.isValid) {
        throw new PipelineError({
          code: 'FINALIZE_FAILED',
          classification: 'NON_RETRYABLE',
          module: 'finalize-stage',
          message: 'Finalize conversion is invalid for the given intermediate source/target.',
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
      return await output.getMimeType();
    } catch (error) {
      if (error instanceof PipelineError) {
        throw error;
      }

      throw new PipelineError({
        code: 'FINALIZE_FAILED',
        classification: 'NON_RETRYABLE',
        module: 'finalize-stage',
        message: `Failed to finalize standard MP4: ${toErrorMessage(error)}`,
        cause: error,
      });
    } finally {
      options.signal?.removeEventListener('abort', abortHandler);
      await input.dispose();
    }
  }
}
