<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { StreamTarget } from 'mediabunny';
import {
  formatVariantLabel,
  parseManifest,
  type ParsedManifestModel,
  type VariantOption,
} from '../../core/manifest/parse-manifest';
import { TEST_LINK_CATALOG, type TestLinkItem, type TestLinkType } from '../../core/manifest/test-link-catalog';
import {
  HlsStreamingOrchestrator,
  isPipelineError,
  type PipelineEvent,
} from '../../core/streaming';
import {
  createBrowserSaveSink,
  type BrowserSaveSinkStatus,
} from '../../core/streaming/browser-save-sink';

type StatusTone = 'idle' | 'running' | 'success' | 'error';
type UiSummary = {
  protocol: string;
  tracks: number | null;
  segments: number | null;
  elapsedMs: number | null;
};

const IS_DEV = import.meta.env.DEV;

const CUSTOM_SOURCE_ID = '__custom__';
const DEFAULT_SOURCE = TEST_LINK_CATALOG[0];
const DEFAULT_URL = DEFAULT_SOURCE?.url ?? 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8';
const EMPTY_SUMMARY: UiSummary = {
  protocol: '-',
  tracks: null,
  segments: null,
  elapsedMs: null,
};

const saveSink = createBrowserSaveSink({
  storageKey: 'test-page-persistent-directory-v1',
});
const orchestrator = new HlsStreamingOrchestrator();

const manifestUrl = ref(DEFAULT_URL);
const parsing = ref(false);
const statusTone = ref<StatusTone>('idle');
const statusText = ref('Waiting for parse.');
const summary = ref<UiSummary>({ ...EMPTY_SUMMARY });
const lastError = ref('');
const parsedModel = ref<ParsedManifestModel | null>(null);
const selectedVariantId = ref('');
const selectedSourceId = ref(DEFAULT_SOURCE?.id ?? CUSTOM_SOURCE_ID);

const saveStatus = ref<BrowserSaveSinkStatus>({
  supported: false,
  platform: 'unsupported',
  hasHandle: false,
  permission: 'unsupported',
});
const saveBusy = ref(false);
const saveMessage = ref('Directory handle not initialized.');
const saveError = ref('');
const saveFileName = ref('media-bee-probe.mp4');
const downloading = ref(false);
const downloadTone = ref<StatusTone>('idle');
const downloadMessage = ref('Waiting for download.');
const downloadError = ref('');
const downloadStage = ref<PipelineEvent['stage'] | 'preparing' | '-'>('-');
const downloadProgress = ref(0);
const downloadThroughputMbps = ref<number | null>(null);
const downloadRequestId = ref('');
const downloadOutputFileName = ref('');
const downloadOutputMime = ref('');
const downloadStartedAtMs = ref<number | null>(null);
const downloadElapsedMs = ref<number | null>(null);
const downloadAbortController = ref<AbortController | null>(null);

const parseDisabled = computed(() => parsing.value || downloading.value || !manifestUrl.value.trim());
const saveOpsDisabled = computed(() => saveBusy.value || downloading.value || !saveStatus.value.supported);
const writeProbeDisabled = computed(
  () => saveBusy.value || downloading.value || !saveStatus.value.supported || saveStatus.value.permission !== 'granted',
);

const selectedVariant = computed(() => {
  if (!parsedModel.value) {
    return null;
  }

  return parsedModel.value.views.renditionOptions.find((variant) => variant.renditionId === selectedVariantId.value) ?? null;
});
const selectedSource = computed<TestLinkItem | null>(() => {
  return TEST_LINK_CATALOG.find((item) => item.id === selectedSourceId.value) ?? null;
});
const isHlsManifest = computed(() => parsedModel.value?.manifest.protocol === 'hls');
const downloadBlockedReason = computed(() => {
  if (parsing.value) {
    return 'Manifest parsing in progress.';
  }

  if (!parsedModel.value) {
    return 'Please parse a manifest first.';
  }

  if (!selectedVariant.value) {
    return 'Please select one rendition.';
  }

  if (!isHlsManifest.value) {
    return 'MPD download path is TODO in this iteration.';
  }

  if (!saveStatus.value.supported) {
    return 'Browser save sink is unsupported on current platform.';
  }

  if (saveBusy.value) {
    return 'Directory handle operation is in progress.';
  }

  return '';
});
const downloadConfirmDisabled = computed(() => downloading.value || downloadBlockedReason.value.length > 0);
const cancelDownloadDisabled = computed(() => !downloading.value);
const downloadProgressPercent = computed(() => `${Math.min(100, Math.max(0, Math.round(downloadProgress.value * 100)))}%`);
const downloadThroughputText = computed(() => {
  if (downloadThroughputMbps.value === null) {
    return '-';
  }

  return `${downloadThroughputMbps.value.toFixed(2)} Mbps`;
});

watch(selectedSourceId, (id) => {
  if (id === CUSTOM_SOURCE_ID) {
    return;
  }

  const picked = TEST_LINK_CATALOG.find((item) => item.id === id);
  if (!picked) {
    return;
  }

  manifestUrl.value = picked.url;
});

function variantLabel(variant: VariantOption): string {
  return formatVariantLabel(variant);
}

function sourceTypeLabel(type: TestLinkType): string {
  if (type === 'hls-clear') {
    return 'HLS clear';
  }
  if (type === 'hls-encrypted') {
    return 'HLS encrypted';
  }
  if (type === 'dash-clear') {
    return 'DASH clear';
  }

  return 'DASH DRM';
}

function sourceDrmLabel(source: TestLinkItem): string {
  if (source.drm === 'none') {
    return 'None';
  }
  if (source.drm === 'aes') {
    return 'AES';
  }
  if (source.drm === 'widevine-playready-fairplay') {
    return 'Widevine/PlayReady/FairPlay';
  }

  return 'Unknown';
}

function saveSupportLabel(): string {
  if (!saveStatus.value.supported) {
    if (saveStatus.value.platform === 'firefox-todo') {
      return 'Firefox TODO (not implemented in this iteration)';
    }

    return 'Unsupported';
  }

  return 'Supported';
}

function downloadStageLabel(stage: PipelineEvent['stage'] | 'preparing' | '-'): string {
  if (stage === '-') {
    return '-';
  }

  if (stage === 'preparing') {
    return 'Preparing';
  }

  return stage.replaceAll('_', ' ');
}

function buildDownloadFileName(requestId: string): string {
  const variant = selectedVariant.value;
  const resolution =
    variant && variant.width !== null && variant.height !== null ? `${variant.width}x${variant.height}` : 'auto';
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');

  return `media-bee-${resolution}-${timestamp}-${requestId}.mp4`;
}

function onPipelineEvent(event: PipelineEvent) {
  downloadRequestId.value = event.requestId;
  downloadStage.value = event.stage;
  downloadProgress.value = event.progress;
  downloadMessage.value = event.message;
  downloadThroughputMbps.value = event.throughputMbps ?? downloadThroughputMbps.value;
}

function onManifestUrlInput() {
  const current = manifestUrl.value.trim();
  if (!current) {
    return;
  }

  const matched = TEST_LINK_CATALOG.find((item) => item.url === current);
  selectedSourceId.value = matched?.id ?? CUSTOM_SOURCE_ID;
}

async function refreshSaveStatus() {
  try {
    saveStatus.value = await saveSink.getStatus();
  } catch (error) {
    saveError.value = error instanceof Error ? error.message : String(error);
  }
}

function cancelDownload() {
  if (!downloadAbortController.value) {
    return;
  }

  downloadMessage.value = 'Cancelling download...';
  downloadAbortController.value.abort('user_cancelled');
}

async function confirmAndDownloadSelectedRendition() {
  if (downloadConfirmDisabled.value) {
    if (downloadBlockedReason.value) {
      downloadTone.value = 'error';
      downloadMessage.value = downloadBlockedReason.value;
    }
    return;
  }

  const model = parsedModel.value;
  const variant = selectedVariant.value;
  if (!model || !variant) {
    downloadTone.value = 'error';
    downloadMessage.value = 'Missing parsed manifest or selected rendition.';
    return;
  }

  if (model.manifest.protocol !== 'hls') {
    downloadTone.value = 'error';
    downloadMessage.value = 'MPD download path is TODO in this iteration.';
    return;
  }

  downloading.value = true;
  downloadTone.value = 'running';
  downloadError.value = '';
  downloadMessage.value = 'Preparing directory handle for streaming output...';
  downloadStage.value = 'preparing';
  downloadProgress.value = 0;
  downloadThroughputMbps.value = null;
  downloadOutputFileName.value = '';
  downloadOutputMime.value = '';
  downloadElapsedMs.value = null;

  const requestId = `download-${Date.now()}`;
  const abortController = new AbortController();
  downloadAbortController.value = abortController;
  downloadRequestId.value = requestId;
  downloadStartedAtMs.value = Date.now();

  try {
    await saveSink.ensureDirectory();
    await refreshSaveStatus();

    const taskWriter = await saveSink.createTaskWriter({
      requestId,
      suggestedFileName: buildDownloadFileName(requestId),
    });
    downloadOutputFileName.value = taskWriter.fileName;

    const result = await orchestrator.run({
      requestId,
      manifestUrl: manifestUrl.value.trim(),
      manifestOptions: {
        preferredRenditionId: variant.renditionId,
      },
      finalTarget: new StreamTarget(taskWriter.writable, {
        chunked: true,
      }),
      signal: abortController.signal,
      onEvent: onPipelineEvent,
    });

    downloadTone.value = 'success';
    downloadStage.value = 'completed';
    downloadProgress.value = 1;
    downloadOutputMime.value = result.finalMimeType;
    downloadMessage.value = `Download completed. File saved as ${taskWriter.fileName}.`;
  } catch (error) {
    if (isPipelineError(error)) {
      if (error.classification === 'CANCELLED' || error.code === 'TASK_CANCELLED') {
        downloadTone.value = 'idle';
        downloadStage.value = 'cancelled';
        downloadMessage.value = 'Download cancelled by user.';
      } else {
        downloadTone.value = 'error';
        downloadStage.value = 'failed';
        downloadError.value = `[${error.module}] ${error.message}`;
        downloadMessage.value = 'Download failed.';
      }
    } else {
      downloadTone.value = 'error';
      downloadStage.value = 'failed';
      downloadError.value = error instanceof Error ? error.message : String(error);
      downloadMessage.value = 'Download failed.';
    }
  } finally {
    downloading.value = false;
    downloadAbortController.value = null;
    const startedAt = downloadStartedAtMs.value;
    if (startedAt !== null) {
      downloadElapsedMs.value = Date.now() - startedAt;
    }
    downloadStartedAtMs.value = null;
  }
}

async function ensureSaveDirectory() {
  saveBusy.value = true;
  saveError.value = '';

  try {
    await saveSink.ensureDirectory();
    await refreshSaveStatus();
    saveMessage.value = 'Directory handle is ready.';
  } catch (error) {
    saveError.value = error instanceof Error ? error.message : String(error);
    saveMessage.value = 'Failed to prepare directory handle.';
  } finally {
    saveBusy.value = false;
  }
}

async function forgetSaveDirectory() {
  saveBusy.value = true;
  saveError.value = '';

  try {
    await saveSink.forgetDirectory();
    await refreshSaveStatus();
    saveMessage.value = 'Persisted directory handle cleared.';
  } catch (error) {
    saveError.value = error instanceof Error ? error.message : String(error);
  } finally {
    saveBusy.value = false;
  }
}

async function writeProbeFile() {
  saveBusy.value = true;
  saveError.value = '';

  try {
    const requestId = `probe-${Date.now()}`;
    const taskWriter = await saveSink.createTaskWriter({
      requestId,
      suggestedFileName: saveFileName.value,
    });

    const writer = taskWriter.writable.getWriter();
    const encoder = new TextEncoder();

    const lines = [
      'MEDIA_BEE_STREAMING_SAVE_PROBE',
      `requestId=${requestId}`,
      `manifest=${manifestUrl.value.trim() || '-'}`,
      `protocol=${summary.value.protocol}`,
      `segments=${summary.value.segments ?? '-'}`,
      `timestamp=${new Date().toISOString()}`,
      '',
    ];

    const payload = encoder.encode(lines.join('\n'));
    const midpoint = Math.floor(payload.byteLength / 2);

    await writer.write({
      type: 'write',
      position: 0,
      data: payload.slice(0, midpoint),
    });

    await writer.write({
      type: 'write',
      position: midpoint,
      data: payload.slice(midpoint),
    });

    await writer.close();

    saveMessage.value = `Probe file written: ${taskWriter.fileName}`;
    await refreshSaveStatus();
  } catch (error) {
    saveError.value = error instanceof Error ? error.message : String(error);
    saveMessage.value = 'Probe write failed.';
  } finally {
    saveBusy.value = false;
  }
}

async function parseCurrentManifest() {
  const url = manifestUrl.value.trim();
  if (!url) {
    statusTone.value = 'error';
    statusText.value = 'Please input a MPD/M3U8 URL.';
    return;
  }

  parsing.value = true;
  statusTone.value = 'running';
  statusText.value = 'Parsing manifest...';
  lastError.value = '';
  summary.value = { ...EMPTY_SUMMARY };
  parsedModel.value = null;
  selectedVariantId.value = '';
  downloadTone.value = 'idle';
  downloadMessage.value = 'Waiting for download.';
  downloadError.value = '';
  downloadStage.value = '-';
  downloadProgress.value = 0;
  downloadThroughputMbps.value = null;
  downloadRequestId.value = '';
  downloadOutputFileName.value = '';
  downloadOutputMime.value = '';
  downloadElapsedMs.value = null;

  try {
    const model = await parseManifest(url, {
      includeExecution: true,
      includeRaw: false,
    });

    summary.value = {
      protocol: model.summary.protocol,
      tracks: model.summary.tracks,
      segments: model.summary.segments,
      elapsedMs: model.summary.elapsedMs,
    };

    parsedModel.value = model;
    selectedVariantId.value = model.views.renditionOptions[0]?.renditionId ?? '';

    statusTone.value = 'success';
    statusText.value = `Done: ${model.manifest.protocolLabel} / ${model.summary.renditions} renditions${
      selectedSource.value?.needsLicense ? ' (license needed for full DRM validation)' : ''
    }`;

    if (IS_DEV) {
      console.debug('[media-bee] parsed manifest model', model);
    }
  } catch (error) {
    const message = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
    statusTone.value = 'error';
    statusText.value = 'Parse failed. Check URL or extension permissions.';
    lastError.value = message;
    summary.value = { ...EMPTY_SUMMARY };
    parsedModel.value = null;
    selectedVariantId.value = '';

    if (IS_DEV) {
      console.error('[media-bee] manifest parse failed', error);
    }
  } finally {
    parsing.value = false;
  }
}

function resetForm() {
  manifestUrl.value = '';
  selectedSourceId.value = CUSTOM_SOURCE_ID;
  statusTone.value = 'idle';
  statusText.value = 'Waiting for parse.';
  lastError.value = '';
  summary.value = { ...EMPTY_SUMMARY };
  parsedModel.value = null;
  selectedVariantId.value = '';
  downloadTone.value = 'idle';
  downloadMessage.value = 'Waiting for download.';
  downloadError.value = '';
  downloadStage.value = '-';
  downloadProgress.value = 0;
  downloadThroughputMbps.value = null;
  downloadRequestId.value = '';
  downloadOutputFileName.value = '';
  downloadOutputMime.value = '';
  downloadElapsedMs.value = null;
}

onMounted(() => {
  void refreshSaveStatus();
});
</script>

<template>
  <main class="page">
    <section class="panel">
      <header class="heading">
        <h1>MPD / M3U8 Manifest Test</h1>
        <p>Output model: manifest / summary / catalog / views / execution (diagnostics/raw in dev only).</p>
      </header>

      <form class="controls" @submit.prevent="parseCurrentManifest">
        <label class="input-wrap" for="source-catalog">
          <span>Test Source</span>
          <select id="source-catalog" v-model="selectedSourceId">
            <option v-for="item in TEST_LINK_CATALOG" :key="item.id" :value="item.id">
              {{ item.name }}
            </option>
            <option :value="CUSTOM_SOURCE_ID">Custom URL</option>
          </select>
        </label>

        <label class="input-wrap" for="manifest-url">
          <span>Manifest URL</span>
          <input
            id="manifest-url"
            v-model="manifestUrl"
            @input="onManifestUrlInput"
            autocomplete="off"
            type="url"
            placeholder="https://example.com/playlist.m3u8"
          />
        </label>

        <div class="actions">
          <button class="primary" type="submit" :disabled="parseDisabled">
            {{ parsing ? 'Parsing...' : 'Parse' }}
          </button>
          <button class="ghost" type="button" :disabled="parsing || downloading" @click="resetForm">Reset</button>
        </div>
      </form>

      <div class="source-info">
        <p><b>Type:</b>{{ selectedSource ? sourceTypeLabel(selectedSource.type) : 'Custom URL' }}</p>
        <p><b>DRM:</b>{{ selectedSource ? sourceDrmLabel(selectedSource) : '-' }}</p>
        <p><b>Note:</b>{{ selectedSource ? selectedSource.note : 'You can input any MPD/M3U8 URL manually.' }}</p>
        <p v-if="selectedSource?.needsLicense" class="source-warning">
          This source can verify parsing and encryption detection, but full decryption path requires license parameters.
        </p>
      </div>

      <p class="status" :data-tone="statusTone">Status: {{ statusText }}</p>
      <p class="hint">Dev mode logs one parsed model snapshot in DevTools Console.</p>
      <p v-if="lastError" class="error">{{ lastError }}</p>
    </section>

    <section class="panel">
      <h2 class="sub-title">Browser Streaming Save (Chromium)</h2>
      <div class="save-grid">
        <article class="card">
          <b>Support</b>
          <span>{{ saveSupportLabel() }}</span>
        </article>
        <article class="card">
          <b>Platform</b>
          <span>{{ saveStatus.platform }}</span>
        </article>
        <article class="card">
          <b>Handle</b>
          <span>{{ saveStatus.hasHandle ? 'Persisted' : 'Missing' }}</span>
        </article>
        <article class="card">
          <b>Permission</b>
          <span>{{ saveStatus.permission }}</span>
        </article>
      </div>

      <div class="save-controls">
        <label class="input-wrap" for="save-file-name">
          <span>Probe File Name</span>
          <input id="save-file-name" v-model="saveFileName" type="text" placeholder="media-bee-probe.mp4" />
        </label>

        <div class="actions">
          <button class="primary" type="button" :disabled="saveOpsDisabled" @click="ensureSaveDirectory">
            {{ saveBusy ? 'Working...' : 'Choose/Reuse Directory' }}
          </button>
          <button class="ghost" type="button" :disabled="saveOpsDisabled" @click="forgetSaveDirectory">Forget Directory</button>
          <button class="primary" type="button" :disabled="writeProbeDisabled" @click="writeProbeFile">Write Probe</button>
        </div>
      </div>

      <p class="status" :data-tone="saveError ? 'error' : 'success'">Save: {{ saveMessage }}</p>
      <p class="hint">Firefox path is TODO in this iteration. Chromium supports persistent directory handle mode.</p>
      <p v-if="saveError" class="error">{{ saveError }}</p>
    </section>

    <section class="panel">
      <div class="summary-grid">
        <article class="card">
          <b>Protocol</b>
          <span>{{ summary.protocol }}</span>
        </article>
        <article class="card">
          <b>Tracks</b>
          <span>{{ summary.tracks ?? '-' }}</span>
        </article>
        <article class="card">
          <b>Segments</b>
          <span>{{ summary.segments ?? '-' }}</span>
        </article>
        <article class="card">
          <b>Elapsed</b>
          <span>{{ summary.elapsedMs === null ? '-' : `${summary.elapsedMs} ms` }}</span>
        </article>
      </div>
    </section>

    <section v-if="parsedModel && parsedModel.views.renditionOptions.length > 0" class="panel">
      <h2 class="sub-title">Rendition Selection</h2>
      <div class="variant-controls">
        <label class="input-wrap" for="variant-selector">
          <span>Rendition</span>
          <select id="variant-selector" v-model="selectedVariantId">
            <option v-for="variant in parsedModel.views.renditionOptions" :key="variant.renditionId" :value="variant.renditionId">
              {{ variantLabel(variant) }}
            </option>
          </select>
        </label>
        <div class="variant-meta">{{ parsedModel.views.renditionOptions.length }} renditions</div>
      </div>

      <div v-if="selectedVariant" class="variant-grid">
        <article class="card">
          <b>Resolution</b>
          <span>{{
            selectedVariant.width !== null && selectedVariant.height !== null
              ? `${selectedVariant.width}x${selectedVariant.height}`
              : selectedVariant.resolutionSource
          }}</span>
        </article>
        <article class="card">
          <b>Bitrate</b>
          <span>{{ selectedVariant.bitrate !== null ? `${(selectedVariant.bitrate / 1_000_000).toFixed(2)} Mbps` : '-' }}</span>
        </article>
        <article class="card">
          <b>Codec</b>
          <span>{{ selectedVariant.codec ?? '-' }}</span>
        </article>
        <article class="card">
          <b>Frame Rate</b>
          <span>{{ selectedVariant.frameRate ?? '-' }}</span>
        </article>
        <article class="card">
          <b>Audio Tracks</b>
          <span>{{ selectedVariant.audioTrackRefs.length }}</span>
        </article>
        <article class="card">
          <b>Subtitle Tracks</b>
          <span>{{ selectedVariant.subtitleTrackRefs.length }}</span>
        </article>
      </div>

      <div class="download-controls">
        <div class="actions">
          <button class="primary" type="button" :disabled="downloadConfirmDisabled" @click="confirmAndDownloadSelectedRendition">
            {{ downloading ? 'Downloading...' : 'Confirm Download' }}
          </button>
          <button class="ghost" type="button" :disabled="cancelDownloadDisabled" @click="cancelDownload">Cancel Download</button>
        </div>
      </div>

      <p class="status" :data-tone="downloadTone">Download: {{ downloadMessage }}</p>
      <p class="hint" v-if="downloadBlockedReason">Blocked: {{ downloadBlockedReason }}</p>
      <p class="hint">Stage: {{ downloadStageLabel(downloadStage) }} / Progress: {{ downloadProgressPercent }} / Throughput: {{ downloadThroughputText }}</p>
      <p class="hint" v-if="downloadRequestId">Request ID: {{ downloadRequestId }}</p>
      <p class="hint" v-if="downloadOutputFileName">Output: {{ downloadOutputFileName }} <span v-if="downloadOutputMime">({{ downloadOutputMime }})</span></p>
      <p class="hint" v-if="downloadElapsedMs !== null">Elapsed: {{ downloadElapsedMs }} ms</p>
      <p v-if="downloadError" class="error">{{ downloadError }}</p>
    </section>
  </main>
</template>

<style scoped>
.page {
  width: min(1080px, 100%);
  margin: 0 auto;
  padding: 28px 20px 40px;
  display: grid;
  gap: 16px;
}

.panel {
  background: color-mix(in srgb, var(--panel) 88%, #f3faf7 12%);
  border: 1px solid var(--line);
  border-radius: 14px;
  padding: 18px;
  box-shadow: 0 10px 32px rgb(20 37 33 / 6%);
}

.heading h1 {
  margin: 0;
  font-size: clamp(1.3rem, 2vw, 1.6rem);
  letter-spacing: 0.02em;
}

.heading p {
  margin: 8px 0 0;
  color: var(--muted);
  font-size: 0.95rem;
}

.controls {
  margin-top: 16px;
  display: grid;
  grid-template-columns: minmax(240px, 320px) 1fr auto;
  gap: 10px;
  align-items: end;
}

.input-wrap {
  display: grid;
  gap: 6px;
}

.input-wrap span {
  font-size: 0.86rem;
  color: var(--muted);
}

.input-wrap input,
.input-wrap select {
  height: 42px;
  border: 1px solid var(--line);
  border-radius: 10px;
  padding: 0 12px;
  color: var(--text);
  background: #f8fcfa;
  outline: none;
  font-family: inherit;
}

.input-wrap input:focus,
.input-wrap select:focus {
  border-color: var(--focus);
  box-shadow: 0 0 0 3px rgb(15 118 110 / 16%);
}

.actions {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}

button {
  height: 42px;
  min-width: 88px;
  border: 1px solid var(--line);
  border-radius: 10px;
  cursor: pointer;
  font-weight: 600;
  font-family: inherit;
}

button:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.primary {
  color: #effcf8;
  border-color: var(--focus);
  background: linear-gradient(135deg, var(--focus), var(--focus-strong));
}

.ghost {
  color: var(--text);
  background: #ffffff;
}

.status {
  margin: 14px 0 0;
  font-weight: 600;
}

.status[data-tone='idle'] {
  color: var(--muted);
}

.status[data-tone='running'] {
  color: var(--focus-strong);
}

.status[data-tone='success'] {
  color: var(--ok);
}

.status[data-tone='error'] {
  color: var(--danger);
}

.hint {
  margin: 6px 0 0;
  color: var(--muted);
  font-size: 0.9rem;
}

.source-info {
  margin-top: 10px;
  border: 1px dashed var(--line);
  border-radius: 10px;
  background: #f7fcfa;
  padding: 10px 12px;
  display: grid;
  gap: 4px;
}

.source-info p {
  margin: 0;
  font-size: 0.88rem;
  color: var(--muted);
}

.source-warning {
  color: #9a6700 !important;
  font-weight: 600;
}

.error {
  margin: 8px 0 0;
  color: var(--danger);
  font-size: 0.9rem;
  word-break: break-word;
}

.summary-grid,
.variant-grid,
.save-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 10px;
}

.variant-grid {
  margin-top: 12px;
  grid-template-columns: repeat(3, minmax(0, 1fr));
}

.save-controls {
  margin-top: 12px;
  display: grid;
  grid-template-columns: minmax(220px, 320px) 1fr;
  gap: 10px;
  align-items: end;
}

.download-controls {
  margin-top: 12px;
}

.card {
  border: 1px solid var(--line);
  border-radius: 12px;
  padding: 12px;
  background: #f7fcfa;
}

.card b {
  display: block;
  color: var(--muted);
  margin-bottom: 6px;
  font-size: 0.8rem;
}

.card span {
  font-size: 1.1rem;
  font-weight: 700;
  letter-spacing: 0.01em;
}

.sub-title {
  margin: 0;
  font-size: 1.05rem;
}

.variant-controls {
  margin-top: 12px;
  display: grid;
  grid-template-columns: 1fr auto;
  gap: 10px;
  align-items: end;
}

.variant-meta {
  height: 42px;
  padding: 0 14px;
  border: 1px dashed var(--line);
  border-radius: 10px;
  display: inline-flex;
  align-items: center;
  font-weight: 600;
  color: var(--muted);
}

@media (max-width: 860px) {
  .controls,
  .variant-controls,
  .save-controls {
    grid-template-columns: 1fr;
  }

  .summary-grid,
  .save-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .variant-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (max-width: 520px) {
  .page {
    padding: 16px 12px 24px;
  }

  .summary-grid,
  .variant-grid,
  .save-grid {
    grid-template-columns: 1fr;
  }
}
</style>
