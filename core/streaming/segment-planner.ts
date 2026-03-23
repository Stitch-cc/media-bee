import { PipelineError } from './errors';
import type {
  AdaptedSegment,
  ManifestAdapterResult,
  SegmentCheckpoint,
  SegmentJob,
  SegmentPlan,
  SegmentPlannerOptions,
} from './types';

function rankTrack(trackRef: string, result: ManifestAdapterResult): number {
  const summary = result.model.views.trackSummaries.find((item) => item.trackId === trackRef);
  if (!summary) {
    return 100;
  }

  if (summary.type === 'video') {
    return 0;
  }

  if (summary.type === 'audio') {
    return 1;
  }

  return 2;
}

function pickSingleTrack(result: ManifestAdapterResult, preferredTrackRef?: string): string {
  const selected = result.selectedTrackRefs;
  if (selected.length === 0) {
    throw new PipelineError({
      code: 'INVALID_MANIFEST',
      classification: 'NON_RETRYABLE',
      module: 'segment-planner',
      message: 'No selected tracks available for planning.',
    });
  }

  if (preferredTrackRef && selected.includes(preferredTrackRef)) {
    return preferredTrackRef;
  }

  const ranked = [...selected].sort((a, b) => rankTrack(a, result) - rankTrack(b, result));
  return ranked[0] ?? selected[0];
}

function applyLiveWindow(segments: AdaptedSegment[], plannerWindowSegments: number): AdaptedSegment[] {
  const media = segments.filter((segment) => segment.kind === 'media');
  const init = segments.filter((segment) => segment.kind === 'init');

  if (media.length <= plannerWindowSegments) {
    return [...init, ...media];
  }

  const selectedMedia = media.slice(-plannerWindowSegments);

  // Keep init segments, but avoid duplicated URLs.
  const initByUrl = new Map<string, AdaptedSegment>();
  for (const segment of init) {
    initByUrl.set(segment.url, segment);
  }

  return [...initByUrl.values(), ...selectedMedia];
}

function buildCheckpoints(jobs: SegmentJob[]): SegmentCheckpoint[] {
  const checkpoints: SegmentCheckpoint[] = [];
  let sequence = 0;

  for (const job of jobs) {
    if (job.kind !== 'media') {
      continue;
    }

    checkpoints.push({
      checkpointId: `cp-${sequence}`,
      jobRef: job.jobId,
      segmentRef: job.segmentRef,
      order: job.order,
      mediaSequence: job.mediaSequence,
    });
    sequence += 1;
  }

  return checkpoints;
}

export class SegmentPlanner {
  plan(result: ManifestAdapterResult, options: SegmentPlannerOptions = {}): SegmentPlan {
    const warnings = [...result.warnings];

    const allowMultiTrack = options.allowMultiTrack === true;
    if (allowMultiTrack) {
      warnings.push('allowMultiTrack=true was requested, but current TS merge pipeline enforces single-track planning.');
    }

    const selectedTrackRef = pickSingleTrack(result, options.preferredTrackRef);
    if (result.selectedTrackRefs.length > 1) {
      warnings.push(`Using single track ${selectedTrackRef} for HLS TS merge. Other tracks were skipped in this iteration.`);
    }

    const segments = result.adaptedSegmentsByTrackRef.get(selectedTrackRef) ?? [];
    if (segments.length === 0) {
      throw new PipelineError({
        code: 'EMPTY_SEGMENT_PLAN',
        classification: 'NON_RETRYABLE',
        module: 'segment-planner',
        message: `No segments found for selected track ${selectedTrackRef}.`,
      });
    }

    const plannerWindowSegments = Math.max(1, options.plannerWindowSegments ?? 24);
    const selectedSegments = result.model.manifest.isLive ? applyLiveWindow(segments, plannerWindowSegments) : segments;

    const jobs: SegmentJob[] = selectedSegments.map((segment, index) => ({
      jobId: `job-${selectedTrackRef}-${segment.segmentRef}`,
      segmentRef: segment.segmentRef,
      trackRef: segment.trackRef,
      kind: segment.kind,
      order: segment.order,
      mediaSequence: segment.mediaSequence,
      url: segment.url,
      durationSec: segment.durationSec,
      byteRange: segment.byteRange,
      discontinuity: segment.discontinuity,
      programDateTime: segment.programDateTime,
      encryption: segment.encryption,
      dependsOn: [...segment.dependsOn],
      priorityHint: index,
    }));

    if (!jobs.some((job) => job.kind === 'media')) {
      throw new PipelineError({
        code: 'EMPTY_SEGMENT_PLAN',
        classification: 'NON_RETRYABLE',
        module: 'segment-planner',
        message: 'Planner produced no media jobs.',
      });
    }

    return {
      manifestUrl: result.model.manifest.url,
      isLive: result.model.manifest.isLive,
      selectedTrackRef,
      jobs,
      checkpoints: buildCheckpoints(jobs),
      warnings,
    };
  }
}
