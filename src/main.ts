import './styles/tokens.css';
import './styles/page.css';
import { createPipeline } from './app/pipeline';
import { type AppContext, createStore, type Mount } from './app/store';
import { DEFAULT_PRESET_ID } from './presets';
import { createFlatRenderer } from './render/flat/flatRenderer';
import { detectRenderMode, type RenderMode } from './render/renderer';
import { mountDownloads } from './ui/downloads';
import { mountInputPanel } from './ui/inputPanel';
import { mountPresetPicker } from './ui/presetPicker';
import { mountScanStatus } from './ui/scanStatus';
import { mountViewControls } from './ui/viewControls';
import { mountWallLabel } from './ui/wallLabel';

function element(id: string): HTMLElement {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing #${id}`);
  return el;
}

function storedMode(): RenderMode | null {
  try {
    const value = localStorage.getItem('relief.mode');
    return value === 'relief' || value === 'flat' ? value : null;
  } catch {
    return null;
  }
}

const stage = element('stage');
stage.tabIndex = 0; // the stage takes keys to orbit
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

const store = createStore({
  content: { type: 'text', text: '' },
  ecc: 'M',
  presetId: DEFAULT_PRESET_ID,
  view: 'orbit',
  mode: 'flat',
  encoded: { ok: false, error: { code: 'EMPTY', message: 'Nothing to encode.' } },
  renderGeneration: 0,
  scan: { status: 'idle' },
});

const specimen = location.origin + import.meta.env.BASE_URL;

function describeStage() {
  const { mode, view, encoded, content } = store.get();
  stage.dataset.mode = mode;
  stage.dataset.view = view;
  // A Wi-Fi code is named by its network: the password is never written into the page.
  const typed = content.type === 'text' ? content.text.trim() : '';
  stage.setAttribute(
    'aria-label',
    !encoded.ok
      ? 'QR code sculpture: no code is shown'
      : content.type === 'wifi'
        ? `QR code sculpture: Wi-Fi network "${content.ssid}"`
        : `QR code sculpture encoding: ${typed === '' ? specimen : typed}`,
  );
}
store.subscribe(describeStage);
describeStage();

let booted = false;
const pipeline = createPipeline(store, createFlatRenderer(stage, { reducedMotion }), {
  specimen,
  onSettled: (settled) => {
    stage.dataset.settled = String(settled);
    // Probing for WebGL can block the page for a moment on a cold start, so it waits until the
    // flat specimen has settled.
    if (settled && !booted) {
      booted = true;
      setTimeout(startRelief, 0);
    }
  },
});

const ctx: AppContext = { store, getRenderer: () => pipeline.getRenderer() };
// The test handle exists only while a test driver controls the browser.
if (navigator.webdriver) (window as unknown as { __relief: AppContext }).__relief = ctx;

const mounts: [string, Mount][] = [
  ['panel', mountInputPanel],
  ['presets', mountPresetPicker],
  ['label', mountWallLabel],
  ['scan-status', mountScanStatus],
  ['downloads', mountDownloads],
  ['views', mountViewControls],
];
for (const [id, mount] of mounts) mount(element(id), ctx);

const flatToggle = element('view-flat');
const fadeMs = reducedMotion ? 0 : 200;
let switching = false;

function webgl2Available(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    gl?.getExtension?.('WEBGL_lose_context')?.loseContext();
    return gl !== null;
  } catch {
    return false;
  }
}
flatToggle.hidden = true;

function remember(mode: RenderMode) {
  try {
    localStorage.setItem('relief.mode', mode);
  } catch {
    // Storage can be blocked; the choice then lasts until the page is closed.
  }
}

/** Loads the relief chunk and hands the stage over: the flat code fades out as the sculpture rises. */
async function enterRelief(): Promise<void> {
  try {
    const { createReliefRenderer } = await import('./render/relief');
    const flat = pipeline.getRenderer();
    const next = createReliefRenderer(stage, { reducedMotion });
    const canvas = stage.querySelector('canvas');
    if (canvas) canvas.style.opacity = '0';
    const swapped = pipeline.swapRenderer(next);
    requestAnimationFrame(() => {
      if (canvas) {
        canvas.style.transition = `opacity ${fadeMs}ms linear`;
        canvas.style.opacity = '1';
      }
      setTimeout(() => flat.dispose(), fadeMs);
    });
    await swapped;
  } catch {
    flatToggle.hidden = true; // relief cannot run here; the page stays flat
  }
}

async function leaveRelief(): Promise<void> {
  const relief = pipeline.getRenderer();
  if (relief.mode !== 'relief') return;
  await pipeline.swapRenderer(createFlatRenderer(stage, { reducedMotion }));
  relief.dispose();
}

flatToggle.addEventListener('click', async () => {
  if (switching) return;
  switching = true;
  try {
    const toFlat = pipeline.getRenderer().mode === 'relief';
    store.set({ fallbackReason: undefined });
    remember(toFlat ? 'flat' : 'relief');
    await (toFlat ? leaveRelief() : enterRelief());
  } finally {
    switching = false;
  }
});

// Context lost for good, or frames too slow even on the low tier: flat, without a reload.
stage.addEventListener('relief-fallback', (event) => {
  const reason = (event as CustomEvent).detail;
  if (reason === 'slow' || reason === 'context-lost') store.set({ fallbackReason: reason });
  void leaveRelief();
});

function startRelief() {
  flatToggle.hidden = !webgl2Available();
  if (detectRenderMode(location.search, storedMode()) === 'relief') void enterRelief();
}
