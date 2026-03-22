<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import {
  formatVariantLabel,
  parseManifest,
  type ParsedManifestModel,
  type VariantOption,
} from '../../core/manifest/parse-manifest';
import { TEST_LINK_CATALOG, type TestLinkItem, type TestLinkType } from '../../core/manifest/test-link-catalog';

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

const manifestUrl = ref(DEFAULT_URL);
const parsing = ref(false);
const statusTone = ref<StatusTone>('idle');
const statusText = ref('Waiting for parse.');
const summary = ref<UiSummary>({ ...EMPTY_SUMMARY });
const lastError = ref('');
const parsedModel = ref<ParsedManifestModel | null>(null);
const selectedVariantId = ref('');
const selectedSourceId = ref(DEFAULT_SOURCE?.id ?? CUSTOM_SOURCE_ID);

const parseDisabled = computed(() => parsing.value || !manifestUrl.value.trim());
const selectedVariant = computed(() => {
  if (!parsedModel.value) {
    return null;
  }

  return parsedModel.value.views.renditionOptions.find((variant) => variant.renditionId === selectedVariantId.value) ?? null;
});
const selectedSource = computed<TestLinkItem | null>(() => {
  return TEST_LINK_CATALOG.find((item) => item.id === selectedSourceId.value) ?? null;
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

function onManifestUrlInput() {
  const current = manifestUrl.value.trim();
  if (!current) {
    return;
  }

  const matched = TEST_LINK_CATALOG.find((item) => item.url === current);
  selectedSourceId.value = matched?.id ?? CUSTOM_SOURCE_ID;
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
}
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
          <button class="ghost" type="button" :disabled="parsing" @click="resetForm">Reset</button>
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
.variant-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 10px;
}

.variant-grid {
  margin-top: 12px;
  grid-template-columns: repeat(3, minmax(0, 1fr));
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
  .variant-controls {
    grid-template-columns: 1fr;
  }

  .summary-grid {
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
  .variant-grid {
    grid-template-columns: 1fr;
  }
}
</style>
