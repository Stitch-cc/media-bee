import type {
  CatalogKey,
  CatalogSegment,
  ParsedManifestModel,
  RenditionOptionView,
  TrackSummaryView,
} from '../manifest';
import { parseManifest } from '../manifest';
import { PipelineError } from './errors';
import type {
  AdaptedSegment,
  ManifestAdapterOptions,
  ManifestAdapterResult,
  SegmentEncryptionContext,
} from './types';

function buildTrackTypeMap(model: ParsedManifestModel): Map<string, TrackSummaryView['type']> {
  const map = new Map<string, TrackSummaryView['type']>();
  for (const summary of model.views.trackSummaries) {
    map.set(summary.trackId, summary.type);
  }

  return map;
}

function pickPreferredRendition(model: ParsedManifestModel, preferredRenditionId?: string): RenditionOptionView {
  const options = model.views.renditionOptions;
  if (options.length === 0) {
    throw new PipelineError({
      code: 'INVALID_MANIFEST',
      classification: 'NON_RETRYABLE',
      module: 'manifest-adapter',
      message: 'No rendition options were parsed from manifest.',
      details: {
        manifestUrl: model.manifest.url,
      },
    });
  }

  if (preferredRenditionId) {
    const explicit = options.find((option) => option.renditionId === preferredRenditionId);
    if (explicit) {
      return explicit;
    }
  }

  const ranked = [...options].sort((a, b) => {
    const bitrateA = a.bitrate ?? -1;
    const bitrateB = b.bitrate ?? -1;
    return bitrateB - bitrateA;
  });

  return ranked[0] ?? options[0];
}

function indexSegments(model: ParsedManifestModel): Map<string, CatalogSegment> {
  const map = new Map<string, CatalogSegment>();
  for (const segment of model.catalog.segments) {
    map.set(segment.segmentId, segment);
  }

  return map;
}

function indexKeys(model: ParsedManifestModel): Map<string, CatalogKey> {
  const map = new Map<string, CatalogKey>();
  for (const key of model.catalog.keys) {
    map.set(key.keyRef, key);
  }

  return map;
}

function indexSegmentToKeyRef(model: ParsedManifestModel): Map<string, string> {
  const map = new Map<string, string>();
  for (const edge of model.catalog.edges.segmentKeys) {
    map.set(edge.segmentRef, edge.keyRef);
  }

  return map;
}

function indexSegmentDependencies(model: ParsedManifestModel): Map<string, string[]> {
  const map = new Map<string, string[]>();
  for (const step of model.execution?.steps ?? []) {
    map.set(step.segmentRef, step.dependsOn);
  }

  return map;
}

function buildEncryptionContext(
  segment: CatalogSegment,
  keyRef: string | null,
  keyByRef: Map<string, CatalogKey>,
): SegmentEncryptionContext {
  const key = keyRef ? keyByRef.get(keyRef) : undefined;

  return {
    isEncrypted: segment.isEncrypted,
    method: segment.method,
    keyRef,
    keyUri: key?.keyUri ?? null,
    iv: key?.iv ?? null,
    kid: key?.kid ?? null,
    pssh: key?.pssh ?? null,
    drmSystem: key?.drmSystem ?? null,
  };
}

function sortSegmentsByOrder(segments: AdaptedSegment[]): AdaptedSegment[] {
  return [...segments].sort((a, b) => {
    if (a.kind !== b.kind) {
      if (a.kind === 'init') {
        return -1;
      }

      return 1;
    }

    if (a.order !== b.order) {
      return a.order - b.order;
    }

    return a.segmentRef.localeCompare(b.segmentRef);
  });
}

export async function parseManifestWithAdapter(
  manifestUrl: string,
  options: ManifestAdapterOptions = {},
): Promise<ManifestAdapterResult> {
  const model = await parseManifest(manifestUrl, {
    includeExecution: true,
    includeRaw: options.includeRaw,
  });

  if (model.manifest.protocol !== 'hls') {
    throw new PipelineError({
      code: 'UNSUPPORTED_PROTOCOL',
      classification: 'NON_RETRYABLE',
      module: 'manifest-adapter',
      message: `Protocol ${model.manifest.protocolLabel} is not supported by the HLS streaming pipeline.`,
      details: {
        manifestUrl,
        protocol: model.manifest.protocol,
      },
    });
  }

  const selectedRendition = pickPreferredRendition(model, options.preferredRenditionId);
  const segmentByRef = indexSegments(model);
  const keyByRef = indexKeys(model);
  const segmentToKeyRef = indexSegmentToKeyRef(model);
  const segmentDependencies = indexSegmentDependencies(model);
  const trackTypeByTrackId = buildTrackTypeMap(model);

  const selectedTrackRefs = selectedRendition.trackRefs.filter((trackRef) => trackTypeByTrackId.get(trackRef) !== 'subtitle');
  if (selectedTrackRefs.length === 0) {
    throw new PipelineError({
      code: 'INVALID_MANIFEST',
      classification: 'NON_RETRYABLE',
      module: 'manifest-adapter',
      message: 'Selected rendition does not contain playable video/audio tracks.',
      details: {
        renditionId: selectedRendition.renditionId,
      },
    });
  }

  const adaptedSegmentsByTrackRef = new Map<string, AdaptedSegment[]>();

  for (const trackRef of selectedTrackRefs) {
    const segmentRefs = model.catalog.edges.trackSegments
      .filter((edge) => edge.trackRef === trackRef)
      .sort((a, b) => a.order - b.order)
      .map((edge) => edge.segmentRef);

    const rawSegments: AdaptedSegment[] = [];
    for (const segmentRef of segmentRefs) {
      const segment = segmentByRef.get(segmentRef);
      if (!segment) {
        continue;
      }

      const keyRef = segmentToKeyRef.get(segmentRef) ?? null;
      rawSegments.push({
        segmentRef,
        trackRef,
        kind: segment.kind,
        order: segment.order,
        mediaSequence: segment.mediaSequence,
        url: segment.url,
        durationSec: segment.durationSec,
        byteRange: segment.byteRange,
        discontinuity: segment.discontinuity,
        programDateTime: segment.programDateTime,
        encryption: buildEncryptionContext(segment, keyRef, keyByRef),
        dependsOn: [...(segmentDependencies.get(segmentRef) ?? [])],
      });
    }

    adaptedSegmentsByTrackRef.set(trackRef, sortSegmentsByOrder(rawSegments));
  }

  const warnings = [...(model.diagnostics?.warnings ?? [])];
  if (selectedTrackRefs.length > 1) {
    warnings.push(
      `Selected rendition has ${selectedTrackRefs.length} tracks. Downstream planner may restrict to single-track TS workflows.`,
    );
  }

  return {
    model,
    selectedRendition,
    selectedTrackRefs,
    adaptedSegmentsByTrackRef,
    warnings,
  };
}
