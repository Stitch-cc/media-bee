import {
  Parser as M3U8Parser,
  type Manifest as M3U8Manifest,
  type PlaylistItem as M3U8PlaylistItem,
  type Segment as M3U8Segment,
} from 'm3u8-parser';
import { parse as parseMpd } from 'mpd-parser';

export type StreamType = 'video' | 'audio' | 'subtitle' | 'unknown';
export type ProtocolKind = 'hls' | 'dash' | 'unknown';
export type ManifestSourceType = 'master' | 'media' | 'mpd' | 'unknown';
export type ResolutionSource = 'master' | 'origin' | 'derived';

export type EncryptionMethod =
  | 'none'
  | 'cenc'
  | 'cbcs'
  | 'sample-aes'
  | 'sample-aes-ctr'
  | 'aes-128'
  | 'aes-128-ecb'
  | 'chacha20'
  | 'custom';

export type ByteRange = {
  start: number;
  end: number;
};

export type ParseSummary = {
  protocol: string;
  renditions: number;
  tracks: number;
  segments: number;
  keys: number;
  executionSteps: number;
  elapsedMs: number;
};

export type CatalogRendition = {
  renditionId: string;
  width: number | null;
  height: number | null;
  bitrate: number | null;
  codec: string | null;
  frameRate: number | null;
  resolutionSource: ResolutionSource;
  playlistUrl: string | null;
};

export type CatalogTrack = {
  trackId: string;
  type: StreamType;
  codec: string | null;
  bitrate: number | null;
  language: string | null;
  groupId: string | null;
  playlistUrl: string | null;
  width: number | null;
  height: number | null;
  frameRate: number | null;
};

export type CatalogSegment = {
  segmentId: string;
  trackRef: string;
  kind: 'init' | 'media';
  order: number;
  mediaSequence: number | null;
  url: string;
  durationSec: number | null;
  byteRange: ByteRange | null;
  discontinuity: boolean;
  programDateTime: string | null;
  isEncrypted: boolean;
  method: EncryptionMethod;
};

export type CatalogKey = {
  keyRef: string;
  method: EncryptionMethod;
  kid: string | null;
  keyUri: string | null;
  iv: string | null;
  pssh: string | null;
  drmSystem: string | null;
};

export type RenditionTrackEdge = {
  renditionRef: string;
  trackRef: string;
  role: 'video' | 'audio' | 'subtitle';
};

export type TrackSegmentEdge = {
  trackRef: string;
  segmentRef: string;
  order: number;
};

export type SegmentKeyEdge = {
  segmentRef: string;
  keyRef: string;
};

export type CatalogGraph = {
  renditions: CatalogRendition[];
  tracks: CatalogTrack[];
  segments: CatalogSegment[];
  keys: CatalogKey[];
  edges: {
    renditionTracks: RenditionTrackEdge[];
    trackSegments: TrackSegmentEdge[];
    segmentKeys: SegmentKeyEdge[];
  };
};

export type RenditionOptionView = {
  renditionId: string;
  width: number | null;
  height: number | null;
  bitrate: number | null;
  codec: string | null;
  frameRate: number | null;
  resolutionSource: ResolutionSource;
  trackRefs: string[];
  audioTrackRefs: string[];
  subtitleTrackRefs: string[];
  segmentCount: number;
};

export type TrackSummaryView = {
  trackId: string;
  type: StreamType;
  codec: string | null;
  bitrate: number | null;
  language: string | null;
  segmentCount: number;
  encrypted: boolean;
  method: EncryptionMethod;
};

export type ParsedManifestView = {
  renditionOptions: RenditionOptionView[];
  trackSummaries: TrackSummaryView[];
};

export type ExecutionStep = {
  stepId: string;
  segmentRef: string;
  dependsOn: string[];
  priorityHint: number;
};

export type ExecutionPlan = {
  steps: ExecutionStep[];
};

export type ManifestDiagnostics = {
  warnings: string[];
  errors: string[];
  notes: string[];
};

export type ParsedManifestRaw = {
  parser: 'm3u8-parser' | 'mpd-parser';
  rootManifest: unknown;
  childPlaylists?: Record<string, unknown>;
};

export type ParsedManifestModel = {
  manifest: {
    url: string;
    protocol: ProtocolKind;
    protocolLabel: string;
    sourceType: ManifestSourceType;
    parser: 'm3u8-parser' | 'mpd-parser';
    isLive: boolean;
    elapsedMs: number;
  };
  summary: ParseSummary;
  catalog: CatalogGraph;
  views: ParsedManifestView;
  execution?: ExecutionPlan;
  diagnostics?: ManifestDiagnostics;
  raw?: ParsedManifestRaw;
};

export type ParsedResourceModel = ParsedManifestModel;
export type VariantOption = RenditionOptionView;

export type ParseManifestOptions = {
  // Raw parser payload is only returned in development mode.
  includeRaw?: boolean;
  includeExecution?: boolean;
};

const IS_DEV = import.meta.env.DEV;

type ParsedByteRange = {
  length?: number;
  offset?: number;
};

type ParsedMap = {
  uri?: string;
  resolvedUri?: string;
  byterange?: ParsedByteRange;
};

type ParsedKey = {
  method?: string;
  uri?: string;
  iv?: unknown;
};

type ParsedContentProtection = Record<string, { attributes?: Record<string, unknown>; pssh?: unknown }>;

type ParsedSegment = M3U8Segment & {
  resolvedUri?: string;
  number?: number;
  byterange?: ParsedByteRange;
  map?: ParsedMap;
  key?: ParsedKey;
  discontinuity?: boolean;
  programDateTime?: string;
  dateTimeString?: string;
};

type ParsedPlaylist = M3U8PlaylistItem & {
  resolvedUri?: string;
  segments?: ParsedSegment[];
  endList?: boolean;
  contentProtection?: ParsedContentProtection;
  attributes?: Record<string, unknown>;
};

type ParsedMediaGroupItem = {
  uri?: string;
  language?: string;
  playlists?: ParsedPlaylist[];
};

type ParsedManifest = M3U8Manifest & {
  uri?: string;
  endList?: boolean;
  segments?: ParsedSegment[];
  playlists?: ParsedPlaylist[];
  mediaGroups?: Record<string, Record<string, Record<string, ParsedMediaGroupItem>>>;
};

type EncryptionDetail = {
  isEncrypted: boolean;
  method: EncryptionMethod;
  rawMethod: string | null;
  kid: string | null;
  keyUri: string | null;
  iv: string | null;
  pssh: string | null;
  drmSystem: string | null;
};

type BuilderState = {
  catalog: CatalogGraph;
  executionSteps: ExecutionStep[];
  keyRefBySignature: Map<string, string>;
  lastStepByTrack: Map<string, string>;
  seq: {
    rendition: number;
    track: number;
    segment: number;
    key: number;
    step: number;
  };
  diagnostics: {
    warnings: string[];
    errors: string[];
    notes: string[];
  };
  includeExecution: boolean;
};

const ENCRYPTED_METHODS = new Set<string>([
  'cenc',
  'cbcs',
  'sample-aes',
  'sample-aes-ctr',
  'aes-128',
  'aes-128-ecb',
  'chacha20',
]);

const VIDEO_CODEC_HINTS = ['avc1', 'avc3', 'hvc1', 'hev1', 'vp09', 'vp9', 'av01', 'dvh1', 'dvhe'];
const AUDIO_CODEC_HINTS = ['mp4a', 'ac-3', 'ec-3', 'opus', 'vorbis', 'flac'];
const SUBTITLE_CODEC_HINTS = ['wvtt', 'stpp', 'ttml', 'vtt', 'srt'];

function toProtocolLabel(protocol: ProtocolKind): string {
  if (protocol === 'hls') {
    return 'M3U8 / HLS';
  }

  if (protocol === 'dash') {
    return 'MPD / DASH';
  }

  return 'Unknown';
}

function detectProtocol(url: string, text: string): ProtocolKind {
  const trimmed = text.trimStart();
  if (trimmed.startsWith('#EXTM3U')) {
    return 'hls';
  }

  if (/^<\?xml|^<MPD/i.test(trimmed) || /<MPD[\s>]/i.test(trimmed)) {
    return 'dash';
  }

  if (/\.m3u8(\?|$)/i.test(url)) {
    return 'hls';
  }

  if (/\.mpd(\?|$)/i.test(url)) {
    return 'dash';
  }

  return 'unknown';
}

function asString(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;
}

function toNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function uniqueStrings(values: string[]): string[] {
  return [...new Set(values.filter((value) => value.trim().length > 0))];
}

function resolveUrl(baseUrl: string, targetUrl: string | null): string | null {
  if (!targetUrl) {
    return null;
  }

  try {
    return new URL(targetUrl, baseUrl).toString();
  } catch {
    return targetUrl;
  }
}

function toByteRange(source?: ParsedByteRange): ByteRange | null {
  if (!source) {
    return null;
  }

  const length = toNumber(source.length);
  if (length === null || length <= 0) {
    return null;
  }

  const offset = toNumber(source.offset) ?? 0;
  return {
    start: offset,
    end: offset + length - 1,
  };
}

function parseResolution(value: unknown): { width: number | null; height: number | null } {
  if (value && typeof value === 'object') {
    const width = toNumber((value as Record<string, unknown>).width);
    const height = toNumber((value as Record<string, unknown>).height);
    return { width, height };
  }

  const text = asString(value);
  if (!text || !text.includes('x')) {
    return { width: null, height: null };
  }

  const [w, h] = text.split('x');
  const width = Number(w);
  const height = Number(h);
  return {
    width: Number.isFinite(width) ? width : null,
    height: Number.isFinite(height) ? height : null,
  };
}

function parseFrameRate(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }

  const text = asString(value);
  if (!text) {
    return null;
  }

  if (text.includes('/')) {
    const [left, right] = text.split('/');
    const n = Number(left);
    const d = Number(right);
    if (Number.isFinite(n) && Number.isFinite(d) && d !== 0) {
      return n / d;
    }
    return null;
  }

  const parsed = Number(text);
  return Number.isFinite(parsed) ? parsed : null;
}

function normalizeMethod(raw: string | null): EncryptionMethod {
  const value = (raw ?? '').trim().toLowerCase();
  if (!value || value === 'none' || value === 'unknown') {
    return 'none';
  }

  if (ENCRYPTED_METHODS.has(value)) {
    return value as EncryptionMethod;
  }

  return 'custom';
}

function noneEncryption(rawMethod: string | null = null): EncryptionDetail {
  return {
    isEncrypted: false,
    method: 'none',
    rawMethod,
    kid: null,
    keyUri: null,
    iv: null,
    pssh: null,
    drmSystem: null,
  };
}

function inferTrackType(codecs: string | null, resolution: { width: number | null; height: number | null }): StreamType {
  if (resolution.width !== null && resolution.height !== null) {
    return 'video';
  }

  if (!codecs) {
    return 'unknown';
  }

  const lower = codecs.toLowerCase();
  if (VIDEO_CODEC_HINTS.some((hint) => lower.includes(hint))) {
    return 'video';
  }

  if (AUDIO_CODEC_HINTS.some((hint) => lower.includes(hint))) {
    return 'audio';
  }

  if (SUBTITLE_CODEC_HINTS.some((hint) => lower.includes(hint))) {
    return 'subtitle';
  }

  return 'unknown';
}

function pickCodec(codecs: string | null, target: StreamType): string | null {
  if (!codecs) {
    return null;
  }

  const parts = codecs
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item.length > 0);

  if (parts.length === 0) {
    return null;
  }

  const hints = target === 'video' ? VIDEO_CODEC_HINTS : target === 'audio' ? AUDIO_CODEC_HINTS : SUBTITLE_CODEC_HINTS;
  return parts.find((item) => hints.some((hint) => item.toLowerCase().startsWith(hint))) ?? parts[0] ?? null;
}

function toHex(input: unknown): string | null {
  if (!input) {
    return null;
  }

  if (typeof input === 'string') {
    const normalized = input.trim().replace(/^0x/i, '').toLowerCase();
    return normalized.length > 0 ? normalized : null;
  }

  if (ArrayBuffer.isView(input)) {
    if (input instanceof Uint32Array) {
      return Array.from(input)
        .map((value) => value.toString(16).padStart(8, '0'))
        .join('');
    }

    const bytes = new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
    return Array.from(bytes)
      .map((value) => value.toString(16).padStart(2, '0'))
      .join('');
  }

  if (Array.isArray(input)) {
    const bytes = input.filter((value): value is number => typeof value === 'number');
    if (bytes.length > 0) {
      return bytes.map((value) => value.toString(16).padStart(2, '0')).join('');
    }
  }

  if (typeof input === 'object') {
    const map = input as Record<string, unknown>;
    const values = Object.keys(map)
      .filter((key) => /^\d+$/.test(key))
      .sort((a, b) => Number(a) - Number(b))
      .map((key) => map[key])
      .filter((value): value is number => typeof value === 'number');

    if (values.length > 0) {
      return values.map((value) => value.toString(16).padStart(2, '0')).join('');
    }
  }

  return null;
}

function parseHlsManifest(text: string, uri: string): ParsedManifest {
  const parser = new M3U8Parser({ uri });
  parser.push(text);
  parser.end();
  return parser.manifest as ParsedManifest;
}

async function fetchText(url: string): Promise<string> {
  const response = await fetch(url, {
    headers: {
      Accept: 'application/vnd.apple.mpegurl, application/dash+xml, text/plain, */*',
    },
  });

  if (!response.ok) {
    throw new Error(`Failed to fetch manifest: ${response.status} ${response.statusText}`);
  }

  return response.text();
}
function createBuilderState(includeExecution: boolean): BuilderState {
  return {
    catalog: {
      renditions: [],
      tracks: [],
      segments: [],
      keys: [],
      edges: {
        renditionTracks: [],
        trackSegments: [],
        segmentKeys: [],
      },
    },
    executionSteps: [],
    keyRefBySignature: new Map<string, string>(),
    lastStepByTrack: new Map<string, string>(),
    seq: {
      rendition: 0,
      track: 0,
      segment: 0,
      key: 0,
      step: 0,
    },
    diagnostics: {
      warnings: [],
      errors: [],
      notes: [],
    },
    includeExecution,
  };
}

function createRenditionId(state: BuilderState): string {
  const id = `rd-${state.seq.rendition}`;
  state.seq.rendition += 1;
  return id;
}

function createTrackId(state: BuilderState): string {
  const id = `tr-${state.seq.track}`;
  state.seq.track += 1;
  return id;
}

function createSegmentId(state: BuilderState): string {
  const id = `sg-${state.seq.segment}`;
  state.seq.segment += 1;
  return id;
}

function createKeyId(state: BuilderState): string {
  const id = `ky-${state.seq.key}`;
  state.seq.key += 1;
  return id;
}

function createStepId(state: BuilderState): string {
  const id = `st-${state.seq.step}`;
  state.seq.step += 1;
  return id;
}

function pushRendition(state: BuilderState, rendition: Omit<CatalogRendition, 'renditionId'>): string {
  const renditionId = createRenditionId(state);
  state.catalog.renditions.push({ renditionId, ...rendition });
  return renditionId;
}

function pushTrack(state: BuilderState, track: Omit<CatalogTrack, 'trackId'>): string {
  const trackId = createTrackId(state);
  state.catalog.tracks.push({ trackId, ...track });
  return trackId;
}

function linkRenditionTrack(state: BuilderState, renditionRef: string, trackRef: string, role: 'video' | 'audio' | 'subtitle'): void {
  state.catalog.edges.renditionTracks.push({ renditionRef, trackRef, role });
}

function resolveHlsSegmentEncryption(segment: ParsedSegment, playlistUrl: string, fallback: EncryptionDetail): EncryptionDetail {
  if (!segment.key) {
    return fallback;
  }

  const rawMethod = asString(segment.key.method)?.toLowerCase() ?? null;
  const method = normalizeMethod(rawMethod);

  if (method === 'none') {
    return noneEncryption(rawMethod);
  }

  return {
    isEncrypted: true,
    method,
    rawMethod,
    kid: null,
    keyUri: resolveUrl(playlistUrl, asString(segment.key.uri)),
    iv: toHex(segment.key.iv),
    pssh: null,
    drmSystem: null,
  };
}

function resolveDashPlaylistEncryption(contentProtection?: ParsedContentProtection): EncryptionDetail {
  if (!contentProtection || Object.keys(contentProtection).length === 0) {
    return noneEncryption();
  }

  const mp4 = contentProtection.mp4protection?.attributes ?? {};
  const rawMethod = asString(mp4.value)?.toLowerCase() ?? 'cenc';
  const method = normalizeMethod(rawMethod);
  const normalizedMethod = method === 'none' ? 'cenc' : method;

  const kid = asString((mp4 as Record<string, unknown>)['cenc:default_KID']) ?? asString((mp4 as Record<string, unknown>).keyId);

  let drmSystem: string | null = null;
  let pssh: string | null = null;
  for (const [name, value] of Object.entries(contentProtection)) {
    if (name === 'mp4protection') {
      continue;
    }

    if (!drmSystem) {
      drmSystem = name;
    }

    if (!pssh) {
      pssh = toHex(value.pssh);
    }
  }

  return {
    isEncrypted: true,
    method: normalizedMethod,
    rawMethod,
    kid,
    keyUri: null,
    iv: null,
    pssh,
    drmSystem,
  };
}

function resolveSegmentUrl(baseUrl: string, segment: ParsedSegment): string | null {
  const direct = asString(segment.resolvedUri);
  if (direct) {
    return direct;
  }

  return resolveUrl(baseUrl, asString(segment.uri));
}

function resolveMapUrl(baseUrl: string, map?: ParsedMap): string | null {
  if (!map) {
    return null;
  }

  if (asString(map.resolvedUri)) {
    return asString(map.resolvedUri);
  }

  return resolveUrl(baseUrl, asString(map.uri));
}

function pushKey(state: BuilderState, detail: EncryptionDetail): string | null {
  if (!detail.isEncrypted) {
    return null;
  }

  const signature = [
    detail.method,
    detail.kid ?? '-',
    detail.keyUri ?? '-',
    detail.iv ?? '-',
    detail.pssh ?? '-',
    detail.drmSystem ?? '-',
  ].join('|');

  const existing = state.keyRefBySignature.get(signature);
  if (existing) {
    return existing;
  }

  const keyRef = createKeyId(state);
  state.catalog.keys.push({
    keyRef,
    method: detail.method,
    kid: detail.kid,
    keyUri: detail.keyUri,
    iv: detail.iv,
    pssh: detail.pssh,
    drmSystem: detail.drmSystem,
  });
  state.keyRefBySignature.set(signature, keyRef);

  if (!detail.kid && !detail.keyUri && !detail.pssh) {
    state.diagnostics.warnings.push(`Encrypted key ${keyRef} has no kid/keyUri/pssh.`);
  }

  return keyRef;
}

function pushExecutionStep(state: BuilderState, trackRef: string, segmentRef: string, priorityHint: number): void {
  if (!state.includeExecution) {
    return;
  }

  const stepId = createStepId(state);
  const dependsOn = state.lastStepByTrack.get(trackRef);
  state.executionSteps.push({
    stepId,
    segmentRef,
    dependsOn: dependsOn ? [dependsOn] : [],
    priorityHint,
  });
  state.lastStepByTrack.set(trackRef, stepId);
}

function pushSegmentNode(
  state: BuilderState,
  params: {
    trackRef: string;
    kind: 'init' | 'media';
    order: number;
    mediaSequence: number | null;
    url: string;
    durationSec: number | null;
    byteRange: ByteRange | null;
    discontinuity: boolean;
    programDateTime: string | null;
    encryption: EncryptionDetail;
    priorityHint: number;
  },
): string {
  const segmentId = createSegmentId(state);
  state.catalog.segments.push({
    segmentId,
    trackRef: params.trackRef,
    kind: params.kind,
    order: params.order,
    mediaSequence: params.mediaSequence,
    url: params.url,
    durationSec: params.durationSec,
    byteRange: params.byteRange,
    discontinuity: params.discontinuity,
    programDateTime: params.programDateTime,
    isEncrypted: params.encryption.isEncrypted,
    method: params.encryption.method,
  });

  state.catalog.edges.trackSegments.push({
    trackRef: params.trackRef,
    segmentRef: segmentId,
    order: params.order,
  });

  const keyRef = pushKey(state, params.encryption);
  if (keyRef) {
    state.catalog.edges.segmentKeys.push({
      segmentRef: segmentId,
      keyRef,
    });
  }

  pushExecutionStep(state, params.trackRef, segmentId, params.priorityHint);
  return segmentId;
}

function extractSegments(playlist: ParsedManifest | ParsedPlaylist | null): ParsedSegment[] {
  if (!playlist || !Array.isArray(playlist.segments)) {
    return [];
  }

  return playlist.segments;
}

function isLivePlaylist(playlist: ParsedManifest | ParsedPlaylist | null): boolean {
  if (!playlist || typeof playlist.endList !== 'boolean') {
    return false;
  }

  return !playlist.endList;
}

function collectTrackSegments(
  state: BuilderState,
  params: {
    trackRef: string;
    playlist: ParsedManifest | ParsedPlaylist | null;
    playlistUrl: string;
    encryptionFallback: EncryptionDetail;
  },
): void {
  const segments = extractSegments(params.playlist);
  const initSeen = new Set<string>();

  for (let i = 0; i < segments.length; i += 1) {
    const segment = segments[i];
    const encryption = resolveHlsSegmentEncryption(segment, params.playlistUrl, params.encryptionFallback);

    const mapUrl = resolveMapUrl(params.playlistUrl, segment.map);
    if (mapUrl && !initSeen.has(mapUrl)) {
      initSeen.add(mapUrl);
      pushSegmentNode(state, {
        trackRef: params.trackRef,
        kind: 'init',
        order: -1,
        mediaSequence: null,
        url: mapUrl,
        durationSec: null,
        byteRange: toByteRange(segment.map?.byterange),
        discontinuity: false,
        programDateTime: null,
        encryption,
        priorityHint: 0,
      });
    }

    const segmentUrl = resolveSegmentUrl(params.playlistUrl, segment);
    if (!segmentUrl) {
      state.diagnostics.warnings.push(`Track ${params.trackRef} has segment without URL.`);
      continue;
    }

    const order = toNumber(segment.number) ?? i;
    const programDateTime = asString(segment.programDateTime) ?? asString(segment.dateTimeString);
    pushSegmentNode(state, {
      trackRef: params.trackRef,
      kind: 'media',
      order,
      mediaSequence: toNumber(segment.number),
      url: segmentUrl,
      durationSec: toNumber(segment.duration),
      byteRange: toByteRange(segment.byterange),
      discontinuity: segment.discontinuity === true,
      programDateTime,
      encryption,
      priorityHint: order,
    });
  }
}

function buildViews(catalog: CatalogGraph): ParsedManifestView {
  const segmentMap = new Map<string, CatalogSegment>();
  for (const segment of catalog.segments) {
    segmentMap.set(segment.segmentId, segment);
  }

  const trackToSegments = new Map<string, CatalogSegment[]>();
  for (const edge of catalog.edges.trackSegments) {
    const segment = segmentMap.get(edge.segmentRef);
    if (!segment) {
      continue;
    }

    const list = trackToSegments.get(edge.trackRef) ?? [];
    list.push(segment);
    trackToSegments.set(edge.trackRef, list);
  }

  const renditionToEdges = new Map<string, RenditionTrackEdge[]>();
  for (const edge of catalog.edges.renditionTracks) {
    const list = renditionToEdges.get(edge.renditionRef) ?? [];
    list.push(edge);
    renditionToEdges.set(edge.renditionRef, list);
  }

  const renditionOptions: RenditionOptionView[] = catalog.renditions.map((rendition) => {
    const edges = renditionToEdges.get(rendition.renditionId) ?? [];
    const trackRefs = edges.map((edge) => edge.trackRef);
    const audioTrackRefs = edges.filter((edge) => edge.role === 'audio').map((edge) => edge.trackRef);
    const subtitleTrackRefs = edges.filter((edge) => edge.role === 'subtitle').map((edge) => edge.trackRef);

    const segmentCount = trackRefs.reduce((count, trackRef) => {
      const segments = trackToSegments.get(trackRef) ?? [];
      return count + segments.filter((segment) => segment.kind === 'media').length;
    }, 0);

    return {
      renditionId: rendition.renditionId,
      width: rendition.width,
      height: rendition.height,
      bitrate: rendition.bitrate,
      codec: rendition.codec,
      frameRate: rendition.frameRate,
      resolutionSource: rendition.resolutionSource,
      trackRefs,
      audioTrackRefs,
      subtitleTrackRefs,
      segmentCount,
    };
  });

  const trackSummaries: TrackSummaryView[] = catalog.tracks.map((track) => {
    const segments = trackToSegments.get(track.trackId) ?? [];
    const mediaSegments = segments.filter((segment) => segment.kind === 'media');
    const firstEncrypted = mediaSegments.find((segment) => segment.isEncrypted);

    return {
      trackId: track.trackId,
      type: track.type,
      codec: track.codec,
      bitrate: track.bitrate,
      language: track.language,
      segmentCount: mediaSegments.length,
      encrypted: Boolean(firstEncrypted),
      method: firstEncrypted?.method ?? 'none',
    };
  });

  return {
    renditionOptions,
    trackSummaries,
  };
}

function summarize(model: ParsedManifestModel): ParseSummary {
  return {
    protocol: model.manifest.protocolLabel,
    renditions: model.catalog.renditions.length,
    tracks: model.catalog.tracks.length,
    segments: model.catalog.segments.filter((segment) => segment.kind === 'media').length,
    keys: model.catalog.keys.length,
    executionSteps: model.execution?.steps.length ?? 0,
    elapsedMs: 0,
  };
}
async function parseHlsToModel(url: string, text: string, options: ParseManifestOptions): Promise<ParsedManifestModel> {
  const state = createBuilderState(options.includeExecution === true);
  const root = parseHlsManifest(text, url);
  const isMaster = Array.isArray(root.playlists) && root.playlists.length > 0;

  const childPlaylistCache = new Map<string, ParsedManifest>();
  const audioTracksByGroup = new Map<string, string[]>();
  const subtitleTracksByGroup = new Map<string, string[]>();

  const loadChildPlaylist = async (playlistUrl: string): Promise<ParsedManifest | null> => {
    const cached = childPlaylistCache.get(playlistUrl);
    if (cached) {
      return cached;
    }

    try {
      const childText = await fetchText(playlistUrl);
      const parsed = parseHlsManifest(childText, playlistUrl);
      childPlaylistCache.set(playlistUrl, parsed);
      return parsed;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      state.diagnostics.warnings.push(`Failed to load child playlist ${playlistUrl}: ${message}`);
      return null;
    }
  };

  const createTrackFromPlaylist = (
    params: {
      type: StreamType;
      attributes: Record<string, unknown>;
      language: string | null;
      groupId: string | null;
      playlistUrl: string | null;
    },
  ): string => {
    const resolution = parseResolution(params.attributes.RESOLUTION);
    const codecs = asString(params.attributes.CODECS);
    const inferredType = params.type === 'unknown' ? inferTrackType(codecs, resolution) : params.type;

    return pushTrack(state, {
      type: inferredType,
      codec: pickCodec(codecs, inferredType),
      bitrate: toNumber(params.attributes.BANDWIDTH),
      language: params.language,
      groupId: params.groupId,
      playlistUrl: params.playlistUrl,
      width: resolution.width,
      height: resolution.height,
      frameRate: parseFrameRate((params.attributes as Record<string, unknown>)['FRAME-RATE']),
    });
  };

  const collectMediaGroupTracks = async (
    kind: 'AUDIO' | 'SUBTITLES',
    role: StreamType,
    sink: Map<string, string[]>,
  ): Promise<void> => {
    const groups = root.mediaGroups?.[kind] ?? {};
    for (const [groupId, names] of Object.entries(groups)) {
      for (const groupItem of Object.values(names ?? {})) {
        const item = groupItem as ParsedMediaGroupItem;

        let playlist: ParsedManifest | ParsedPlaylist | null = null;
        let playlistUrl: string | null = null;

        if (Array.isArray(item.playlists) && item.playlists.length > 0) {
          playlist = item.playlists[0];
          playlistUrl = asString(item.playlists[0].resolvedUri) ?? resolveUrl(url, asString(item.playlists[0].uri));
        } else if (item.uri) {
          playlistUrl = resolveUrl(url, item.uri);
          if (playlistUrl) {
            playlist = await loadChildPlaylist(playlistUrl);
          }
        }

        const attributes = (playlist as ParsedPlaylist | null)?.attributes ?? {};
        const trackRef = createTrackFromPlaylist({
          type: role,
          attributes,
          language: asString(item.language),
          groupId,
          playlistUrl,
        });

        const refs = sink.get(groupId) ?? [];
        refs.push(trackRef);
        sink.set(groupId, refs);

        if (playlist && playlistUrl) {
          collectTrackSegments(state, {
            trackRef,
            playlist,
            playlistUrl,
            encryptionFallback: noneEncryption(),
          });
        }
      }
    }
  };

  if (isMaster) {
    await collectMediaGroupTracks('AUDIO', 'audio', audioTracksByGroup);
    await collectMediaGroupTracks('SUBTITLES', 'subtitle', subtitleTracksByGroup);

    for (const playlist of root.playlists ?? []) {
      const attributes = playlist.attributes ?? {};
      const playlistUrl = asString(playlist.resolvedUri) ?? resolveUrl(url, asString(playlist.uri));
      const childPlaylist = playlistUrl ? await loadChildPlaylist(playlistUrl) : null;

      const trackRef = createTrackFromPlaylist({
        type: 'video',
        attributes,
        language: null,
        groupId: null,
        playlistUrl,
      });

      const resolution = parseResolution(attributes.RESOLUTION);
      const codecs = asString(attributes.CODECS);
      const renditionRef = pushRendition(state, {
        width: resolution.width,
        height: resolution.height,
        bitrate: toNumber(attributes.BANDWIDTH),
        codec: pickCodec(codecs, 'video') ?? pickCodec(codecs, 'audio'),
        frameRate: parseFrameRate((attributes as Record<string, unknown>)['FRAME-RATE']),
        resolutionSource: resolution.width !== null && resolution.height !== null ? 'master' : 'derived',
        playlistUrl,
      });

      linkRenditionTrack(state, renditionRef, trackRef, 'video');

      const audioGroupId = asString(attributes.AUDIO);
      if (audioGroupId) {
        for (const audioTrackRef of audioTracksByGroup.get(audioGroupId) ?? []) {
          linkRenditionTrack(state, renditionRef, audioTrackRef, 'audio');
        }
      }

      const subtitleGroupId = asString(attributes.SUBTITLES);
      if (subtitleGroupId) {
        for (const subtitleTrackRef of subtitleTracksByGroup.get(subtitleGroupId) ?? []) {
          linkRenditionTrack(state, renditionRef, subtitleTrackRef, 'subtitle');
        }
      }

      if (childPlaylist && playlistUrl) {
        collectTrackSegments(state, {
          trackRef,
          playlist: childPlaylist,
          playlistUrl,
          encryptionFallback: noneEncryption(),
        });
      }
    }
  } else {
    state.diagnostics.notes.push('Media-playlist-only HLS: resolutionSource is Origin.');

    const trackRef = pushTrack(state, {
      type: 'video',
      codec: null,
      bitrate: null,
      language: null,
      groupId: null,
      playlistUrl: url,
      width: null,
      height: null,
      frameRate: null,
    });

    const renditionRef = pushRendition(state, {
      width: null,
      height: null,
      bitrate: null,
      codec: null,
      frameRate: null,
      resolutionSource: 'origin',
      playlistUrl: url,
    });

    linkRenditionTrack(state, renditionRef, trackRef, 'video');
    collectTrackSegments(state, {
      trackRef,
      playlist: root,
      playlistUrl: url,
      encryptionFallback: noneEncryption(),
    });
  }

  const includeDebugMeta = IS_DEV;
  const includeRawPayload = includeDebugMeta && options.includeRaw === true;

  const rawChildren: Record<string, unknown> = {};
  if (includeRawPayload) {
    for (const [playlistUrl, playlist] of childPlaylistCache.entries()) {
      rawChildren[playlistUrl] = playlist;
    }
  }

  const diagnostics: ManifestDiagnostics = {
    warnings: uniqueStrings(state.diagnostics.warnings),
    errors: uniqueStrings(state.diagnostics.errors),
    notes: uniqueStrings(state.diagnostics.notes),
  };

  const model: ParsedManifestModel = {
    manifest: {
      url,
      protocol: 'hls',
      protocolLabel: toProtocolLabel('hls'),
      sourceType: isMaster ? 'master' : 'media',
      parser: 'm3u8-parser',
      isLive: isMaster
        ? [...childPlaylistCache.values()].some((playlist) => isLivePlaylist(playlist))
        : isLivePlaylist(root),
      elapsedMs: 0,
    },
    summary: {
      protocol: toProtocolLabel('hls'),
      renditions: 0,
      tracks: 0,
      segments: 0,
      keys: 0,
      executionSteps: 0,
      elapsedMs: 0,
    },
    catalog: state.catalog,
    views: {
      renditionOptions: [],
      trackSummaries: [],
    },
    execution: options.includeExecution ? { steps: state.executionSteps } : undefined,
    ...(includeDebugMeta ? { diagnostics } : {}),
    ...(includeRawPayload
      ? {
          raw: {
            parser: 'm3u8-parser',
            rootManifest: root,
            childPlaylists: rawChildren,
          },
        }
      : {}),
  };

  model.views = buildViews(model.catalog);
  model.summary = summarize(model);
  return model;
}

function parseDashToModel(url: string, text: string, options: ParseManifestOptions): ParsedManifestModel {
  const state = createBuilderState(options.includeExecution === true);

  const root = parseMpd(text, {
    manifestUri: url,
    eventHandler: (event: { type?: string; message?: string }) => {
      if (!event?.message) {
        return;
      }

      if (event.type === 'error') {
        state.diagnostics.errors.push(event.message);
      } else {
        state.diagnostics.warnings.push(event.message);
      }
    },
  }) as ParsedManifest;

  const audioTracksByGroup = new Map<string, string[]>();
  const subtitleTracksByGroup = new Map<string, string[]>();

  const pushTrackFromDashPlaylist = (
    playlist: ParsedPlaylist,
    role: StreamType,
    groupId: string | null,
    language: string | null,
  ): string => {
    const attributes = playlist.attributes ?? {};
    const resolution = parseResolution(attributes.RESOLUTION);
    const codecs = asString(attributes.CODECS);
    const inferredType = role === 'unknown' ? inferTrackType(codecs, resolution) : role;

    const trackRef = pushTrack(state, {
      type: inferredType,
      codec: pickCodec(codecs, inferredType),
      bitrate: toNumber(attributes.BANDWIDTH),
      language,
      groupId,
      playlistUrl: asString(playlist.resolvedUri) ?? resolveUrl(url, asString(playlist.uri)),
      width: resolution.width,
      height: resolution.height,
      frameRate: parseFrameRate((attributes as Record<string, unknown>)['FRAME-RATE']),
    });

    const playlistUrl = asString(playlist.resolvedUri) ?? resolveUrl(url, asString(playlist.uri)) ?? url;
    collectTrackSegments(state, {
      trackRef,
      playlist,
      playlistUrl,
      encryptionFallback: resolveDashPlaylistEncryption(playlist.contentProtection),
    });

    return trackRef;
  };

  const collectDashGroupTracks = (
    kind: 'AUDIO' | 'SUBTITLES',
    role: StreamType,
    sink: Map<string, string[]>,
  ): void => {
    const groups = root.mediaGroups?.[kind] ?? {};
    for (const [groupId, names] of Object.entries(groups)) {
      for (const groupItem of Object.values(names ?? {})) {
        const item = groupItem as ParsedMediaGroupItem;
        for (const playlist of item.playlists ?? []) {
          const trackRef = pushTrackFromDashPlaylist(playlist, role, groupId, asString(item.language));
          const refs = sink.get(groupId) ?? [];
          refs.push(trackRef);
          sink.set(groupId, refs);
        }
      }
    }
  };

  collectDashGroupTracks('AUDIO', 'audio', audioTracksByGroup);
  collectDashGroupTracks('SUBTITLES', 'subtitle', subtitleTracksByGroup);

  for (const playlist of root.playlists ?? []) {
    const attributes = playlist.attributes ?? {};
    const resolution = parseResolution(attributes.RESOLUTION);
    const codecs = asString(attributes.CODECS);
    const trackRef = pushTrackFromDashPlaylist(playlist, 'video', null, null);

    const renditionRef = pushRendition(state, {
      width: resolution.width,
      height: resolution.height,
      bitrate: toNumber(attributes.BANDWIDTH),
      codec: pickCodec(codecs, 'video') ?? pickCodec(codecs, 'audio'),
      frameRate: parseFrameRate((attributes as Record<string, unknown>)['FRAME-RATE']),
      resolutionSource: resolution.width !== null && resolution.height !== null ? 'master' : 'derived',
      playlistUrl: asString(playlist.resolvedUri) ?? resolveUrl(url, asString(playlist.uri)),
    });

    linkRenditionTrack(state, renditionRef, trackRef, 'video');

    const audioGroupId = asString(attributes.AUDIO);
    if (audioGroupId) {
      for (const audioTrackRef of audioTracksByGroup.get(audioGroupId) ?? []) {
        linkRenditionTrack(state, renditionRef, audioTrackRef, 'audio');
      }
    }

    const subtitleGroupId = asString(attributes.SUBTITLES);
    if (subtitleGroupId) {
      for (const subtitleTrackRef of subtitleTracksByGroup.get(subtitleGroupId) ?? []) {
        linkRenditionTrack(state, renditionRef, subtitleTrackRef, 'subtitle');
      }
    }
  }

  if (state.catalog.renditions.length === 0) {
    state.diagnostics.notes.push('No DASH renditions were extracted from root.playlists.');
  }

  const includeDebugMeta = IS_DEV;
  const includeRawPayload = includeDebugMeta && options.includeRaw === true;

  const diagnostics: ManifestDiagnostics = {
    warnings: uniqueStrings(state.diagnostics.warnings),
    errors: uniqueStrings(state.diagnostics.errors),
    notes: uniqueStrings(state.diagnostics.notes),
  };

  const model: ParsedManifestModel = {
    manifest: {
      url,
      protocol: 'dash',
      protocolLabel: toProtocolLabel('dash'),
      sourceType: 'mpd',
      parser: 'mpd-parser',
      isLive: typeof root.endList === 'boolean' ? !root.endList : false,
      elapsedMs: 0,
    },
    summary: {
      protocol: toProtocolLabel('dash'),
      renditions: 0,
      tracks: 0,
      segments: 0,
      keys: 0,
      executionSteps: 0,
      elapsedMs: 0,
    },
    catalog: state.catalog,
    views: {
      renditionOptions: [],
      trackSummaries: [],
    },
    execution: options.includeExecution ? { steps: state.executionSteps } : undefined,
    ...(includeDebugMeta ? { diagnostics } : {}),
    ...(includeRawPayload
      ? {
          raw: {
            parser: 'mpd-parser',
            rootManifest: root,
          },
        }
      : {}),
  };

  model.views = buildViews(model.catalog);
  model.summary = summarize(model);
  return model;
}

export async function parseManifest(url: string, options: ParseManifestOptions = {}): Promise<ParsedManifestModel> {
  const startedAt = performance.now();
  const text = await fetchText(url);
  const protocol = detectProtocol(url, text);

  if (protocol === 'unknown') {
    throw new Error('Unsupported manifest format. Only HLS (m3u8) and DASH (mpd) are supported.');
  }

  const model = protocol === 'hls' ? await parseHlsToModel(url, text, options) : parseDashToModel(url, text, options);

  const elapsedMs = Math.round(performance.now() - startedAt);
  model.manifest.elapsedMs = elapsedMs;
  model.summary.elapsedMs = elapsedMs;
  return model;
}

export const parseManifestToModel = parseManifest;

export function formatVariantLabel(variant: RenditionOptionView): string {
  const resolution =
    variant.width !== null && variant.height !== null
      ? `${variant.width}x${variant.height}`
      : variant.resolutionSource === 'origin'
        ? 'Origin'
        : 'Derived';
  const bitrate = variant.bitrate !== null ? `${(variant.bitrate / 1_000_000).toFixed(2)} Mbps` : '-';
  const codec = variant.codec ?? '-';
  return `${resolution} / ${bitrate} / ${codec}`;
}


