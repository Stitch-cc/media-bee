import { BufferSource, type Source, type StreamTargetChunk } from 'mediabunny';
import { PipelineError } from './errors';

export interface IntermediateArtifactStore {
  readonly writable: WritableStream<StreamTargetChunk>;
  createSource(): Promise<Source>;
  getSize(): number;
  toUint8Array(): Uint8Array;
  reset(): void;
}

export class MemoryIntermediateStore implements IntermediateArtifactStore {
  private buffer = new Uint8Array(0);
  private size = 0;

  readonly writable = new WritableStream<StreamTargetChunk>({
    write: async (chunk) => {
      if (chunk.type !== 'write') {
        throw new PipelineError({
          code: 'OUTPUT_FAILED',
          classification: 'NON_RETRYABLE',
          module: 'output-sink',
          message: `Unsupported chunk type: ${String(chunk.type)}`,
        });
      }

      const start = chunk.position;
      const end = start + chunk.data.byteLength;
      this.ensureCapacity(end);
      this.buffer.set(chunk.data, start);
      this.size = Math.max(this.size, end);
    },
  });

  async createSource(): Promise<Source> {
    return new BufferSource(this.toUint8Array());
  }

  getSize(): number {
    return this.size;
  }

  toUint8Array(): Uint8Array {
    return this.buffer.slice(0, this.size);
  }

  reset(): void {
    this.buffer = new Uint8Array(0);
    this.size = 0;
  }

  private ensureCapacity(required: number): void {
    if (required <= this.buffer.byteLength) {
      return;
    }

    let capacity = Math.max(1, this.buffer.byteLength);
    while (capacity < required) {
      capacity *= 2;
    }

    const next = new Uint8Array(capacity);
    next.set(this.buffer);
    this.buffer = next;
  }
}

export function createFileSystemChunkWritable(file: FileSystemWritableFileStream): WritableStream<StreamTargetChunk> {
  return new WritableStream<StreamTargetChunk>({
    write: async (chunk) => {
      if (chunk.type !== 'write') {
        return;
      }

      await file.write({
        type: 'write',
        position: chunk.position,
        data: chunk.data,
      });
    },
    close: async () => {
      await file.close();
    },
  });
}

export function createAppendOnlyChunkWritable(writable: WritableStream<Uint8Array>): WritableStream<StreamTargetChunk> {
  const writer = writable.getWriter();
  let expectedPosition = 0;

  return new WritableStream<StreamTargetChunk>({
    write: async (chunk) => {
      if (chunk.type !== 'write') {
        return;
      }

      if (chunk.position !== expectedPosition) {
        throw new PipelineError({
          code: 'OUTPUT_FAILED',
          classification: 'NON_RETRYABLE',
          module: 'output-sink',
          message: `Append-only sink received non-sequential position ${chunk.position}, expected ${expectedPosition}.`,
        });
      }

      await writer.write(chunk.data);
      expectedPosition += chunk.data.byteLength;
    },
    close: async () => {
      await writer.close();
    },
    abort: async (reason) => {
      await writer.abort(reason);
    },
  });
}
