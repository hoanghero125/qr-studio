import type { Locator, Page } from '@playwright/test';
import type { AppContext } from '../src/app/store';
import type { Content } from '../src/core/content';
import type { Preset } from '../src/presets/types';
import { decodeRgba } from '../test/helpers/decodeRgba';

export { decodeRgba };

export const QUIET_ZONE = 4;
export const PLASTER_INK = '#1F1E1C';
export const PLASTER_PAPER = '#F1EEE8';

export interface Rgba {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

export interface MatrixView {
  payload: string;
  size: number;
  modules: number[];
}

type WithHandle = { __relief: AppContext };

/** Opens the built site with a render mode override and waits for the stage to settle. */
export async function openStage(page: Page, query = '?render=flat'): Promise<void> {
  await page.goto(`./${query}`);
  await page.locator('#stage[data-settled="true"]').waitFor();
}

/** The address of the site's own page, which the page shows when nothing has been typed. */
export function specimenOf(page: Page): Promise<string> {
  return page.evaluate(() => `${location.origin}/qr-studio/`);
}

export async function setContent(page: Page, content: Content): Promise<void> {
  await page.evaluate((c) => {
    (window as unknown as WithHandle).__relief.store.set({ content: c });
  }, content);
}

export async function setText(page: Page, text: string): Promise<void> {
  await setContent(page, { type: 'text', text });
  await page.locator('#stage[data-settled="true"]').waitFor();
}

/** The matrix currently held in the store, or null when the content is in error. */
export async function currentMatrix(page: Page): Promise<MatrixView | null> {
  return page.evaluate(() => {
    const e = (window as unknown as WithHandle).__relief.store.get().encoded;
    return e.ok
      ? { payload: e.value.payload, size: e.value.size, modules: Array.from(e.value.modules) }
      : null;
  });
}

export async function requireMatrix(page: Page): Promise<MatrixView> {
  const m = await currentMatrix(page);
  if (!m) throw new Error('the store holds no matrix');
  return m;
}

/** Rebuilds pixels that the page sent as one base64 string. */
function pixelsFromBase64(b64: string): Uint8ClampedArray {
  const binary = atob(b64);
  const out = new Uint8ClampedArray(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

/** captureTop(n) of the current renderer, sent to Node as one base64 string. */
export async function captureTop(page: Page, sizePx: number): Promise<Rgba> {
  const raw = await page.evaluate((n) => {
    const img = (window as unknown as WithHandle).__relief.getRenderer().captureTop(n);
    const bytes = new Uint8Array(img.data.buffer, img.data.byteOffset, img.data.byteLength);
    let text = '';
    for (let i = 0; i < bytes.length; i += 0x8000) {
      text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    }
    return { width: img.width, height: img.height, b64: btoa(text) };
  }, sizePx);
  return { width: raw.width, height: raw.height, data: pixelsFromBase64(raw.b64) };
}

/**
 * A screenshot of the element as RGBA, decoded by the browser. When the element holds exactly
 * one inline svg (the flat renderer), only the svg is captured: it is the code with its quiet
 * zone, so the decoder gets a smaller image.
 */
export async function screenshotRgba(page: Page, target: Locator): Promise<Rgba> {
  const svg = target.locator('svg');
  const shot = (await svg.count()) === 1 ? svg : target;
  const png = await shot.screenshot();
  const base64 = png.toString('base64');
  const raw = await page.evaluate(async (b64) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('no 2d context');
    ctx.drawImage(img, 0, 0);
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const bytes = new Uint8Array(data.data.buffer, data.data.byteOffset, data.data.byteLength);
    let text = '';
    for (let i = 0; i < bytes.length; i += 0x8000) {
      text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    }
    return { width: data.width, height: data.height, b64: btoa(text) };
  }, base64);
  return { width: raw.width, height: raw.height, data: pixelsFromBase64(raw.b64) };
}

export async function decodedText(image: Rgba): Promise<string | null> {
  const result = await decodeRgba(image);
  return result ? result.text : null;
}

function hexToRgb(hex: string): [number, number, number] {
  const n = Number.parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export type Transform = 'mirror' | 'transpose' | 'rotate90' | 'rotate180';

/** The matrix as it would look after a mirror, a transpose or a rotation. */
export function transformMatrix(m: MatrixView, how: Transform): MatrixView {
  const n = m.size;
  const out = new Array<number>(n * n).fill(0);
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      const v = m.modules[r * n + c] ?? 0;
      const [nr, nc] =
        how === 'mirror'
          ? [r, n - 1 - c]
          : how === 'transpose'
            ? [c, r]
            : how === 'rotate90'
              ? [c, n - 1 - r]
              : [n - 1 - r, n - 1 - c];
      out[nr * n + nc] = v;
    }
  }
  return { payload: m.payload, size: n, modules: out };
}

/** The image as it would look after a mirror, a transpose or a rotation. */
export function transformImage(img: Rgba, how: Transform): Rgba {
  const n = img.width;
  const data = new Uint8ClampedArray(img.data.length);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const [nx, ny] =
        how === 'mirror'
          ? [n - 1 - x, y]
          : how === 'transpose'
            ? [y, x]
            : how === 'rotate90'
              ? [n - 1 - y, x]
              : [n - 1 - x, n - 1 - y];
      const from = (y * n + x) * 4;
      const to = (ny * n + nx) * 4;
      for (let k = 0; k < 4; k++) data[to + k] = img.data[from + k] ?? 0;
    }
  }
  return { width: n, height: n, data };
}

/**
 * How many cells of matrix plus quiet zone have the right colour at their centre
 * (the nearer of ink and paper wins). Row 0 is at the top, column 0 at the left.
 */
export function cellMismatches(
  img: Rgba,
  m: MatrixView,
  ink = PLASTER_INK,
  paper = PLASTER_PAPER,
): number {
  const cellsPerSide = m.size + 2 * QUIET_ZONE;
  const inkRgb = hexToRgb(ink);
  const paperRgb = hexToRgb(paper);
  let wrong = 0;
  for (let row = 0; row < cellsPerSide; row++) {
    for (let col = 0; col < cellsPerSide; col++) {
      const x = Math.min(img.width - 1, Math.floor(((col + 0.5) * img.width) / cellsPerSide));
      const y = Math.min(img.height - 1, Math.floor(((row + 0.5) * img.height) / cellsPerSide));
      const i = (y * img.width + x) * 4;
      const px = [img.data[i] ?? 0, img.data[i + 1] ?? 0, img.data[i + 2] ?? 0];
      const dist = (c: number[]) => px.reduce((s, v, k) => s + (v - (c[k] ?? 0)) ** 2, 0);
      const dark = (m.modules[(row - QUIET_ZONE) * m.size + (col - QUIET_ZONE)] ?? 0) === 1;
      const inBounds =
        row >= QUIET_ZONE &&
        col >= QUIET_ZONE &&
        row < m.size + QUIET_ZONE &&
        col < m.size + QUIET_ZONE;
      const expectInk = inBounds && dark;
      const isInk = dist(inkRgb) < dist(paperRgb);
      if (expectInk !== isInk) wrong++;
    }
  }
  return wrong;
}

/** A complete preset, for calls that need one; only the colours matter to the flat renderer. */
export function presetWithColours(ink: string, paper: string): Preset {
  return {
    id: 'plaster',
    name: 'Plaster',
    medium: 'Graphite on plaster',
    ink,
    paper,
    page: { background: '#E9E6E0', text: '#1C1B19', muted: '#8A867E', accent: '#1C1B19' },
    block: { color: '#222120', roughness: 0.85, metalness: 0, grain: 0.3 },
    tablet: { color: '#EFEBE4', roughness: 0.9, metalness: 0, grain: 0.5 },
    plinth: { color: '#E3DFD8', roughness: 0.95, metalness: 0, grain: 0.4 },
    relief: { height: 0.5, inset: 0.04, bevel: 0.06, heightVariation: 0, contactShadow: 0.12 },
    key: { azimuth: -40, elevation: 58, color: '#FFF6EA', intensity: 2.2, softness: 6 },
    softboxes: [
      { azimuth: -50, elevation: 40, width: 90, height: 60, color: '#FFFFFF', intensity: 4 },
      { azimuth: 120, elevation: 30, width: 60, height: 40, color: '#FFFFFF', intensity: 1 },
    ],
    studio: '#B9B6B0',
    envIntensity: 0.7,
    exposure: 1,
  };
}

type Env = { process?: { env: Record<string, string | undefined> } };

/** Scales every wait for the relief renderer, which runs on a CPU rasteriser here. */
export function reliefWait(ms: number): number {
  const scale = Number((globalThis as Env).process?.env.RELIEF_WAIT_SCALE ?? '1');
  return Math.round(ms * (Number.isFinite(scale) && scale > 0 ? scale : 1));
}

/** Generous bounds for loading, settling and the opening move of the relief renderer. */
export const RELIEF_TEST_TIMEOUT = 180_000;
export const RELIEF_SETTLE_TIMEOUT = 90_000;

export const STAGE_SETTLED = '#stage[data-settled="true"]';

/** Opens the built site on the relief renderer and waits until the sculpture has settled. */
export async function openRelief(page: Page, query = '?render=relief'): Promise<void> {
  await page.goto(`./${query}`);
  await page
    .locator(`#stage[data-mode="relief"][data-settled="true"]`)
    .waitFor({ timeout: reliefWait(RELIEF_SETTLE_TIMEOUT) });
  // The scan check of the settled picture is one long main-thread task on a software
  // rasteriser; later steps start only once it is over.
  await page
    .locator('#scan-status:not([data-status="checking"])')
    .waitFor({ state: 'attached', timeout: reliefWait(RELIEF_SETTLE_TIMEOUT * 2) });
}

export async function waitSettled(page: Page): Promise<void> {
  await page.locator(STAGE_SETTLED).waitFor({ timeout: reliefWait(RELIEF_SETTLE_TIMEOUT) });
}

/** Counts every call of requestAnimationFrame in `window.__rafCalls`. Use before navigation. */
export async function countAnimationFrames(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as { __rafCalls: number };
    w.__rafCalls = 0;
    const original = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (cb: FrameRequestCallback) => {
      w.__rafCalls++;
      return original(cb);
    };
  });
}

export function animationFrameCalls(page: Page): Promise<number> {
  return page.evaluate(() => (window as unknown as { __rafCalls: number }).__rafCalls);
}

/** Waits until no frame has been requested for `quietMs`. */
export async function waitForNoFrames(
  page: Page,
  quietMs = 800,
  timeoutMs = 60_000,
): Promise<void> {
  const deadline = Date.now() + reliefWait(timeoutMs);
  let last = await animationFrameCalls(page);
  let since = Date.now();
  while (Date.now() < deadline) {
    await page.waitForTimeout(100);
    const now = await animationFrameCalls(page);
    if (now !== last) {
      last = now;
      since = Date.now();
    } else if (Date.now() - since >= quietMs) {
      return;
    }
  }
  throw new Error('the page kept requesting animation frames');
}

/** Frames requested during `ms` of waiting. */
export async function framesDuring(page: Page, ms: number): Promise<number> {
  const before = await animationFrameCalls(page);
  await page.waitForTimeout(ms);
  return (await animationFrameCalls(page)) - before;
}

/** Records console errors and uncaught page errors. */
export function collectErrors(page: Page): { console: string[]; uncaught: string[] } {
  const found = { console: [] as string[], uncaught: [] as string[] };
  page.on('console', (m) => {
    if (m.type() === 'error') found.console.push(m.text());
  });
  page.on('pageerror', (e) => found.uncaught.push(e.message));
  return found;
}

/** Makes every `getContext('webgl2')` request succeed in software, as a capable machine would. */
export async function allowSoftwareWebGl(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (
      this: HTMLCanvasElement,
      type: string,
      attributes?: unknown,
    ) {
      const attrs =
        attributes && typeof attributes === 'object'
          ? { ...(attributes as object), failIfMajorPerformanceCaveat: false }
          : attributes;
      return (original as (t: string, a?: unknown) => unknown).call(this, type, attrs);
    } as typeof original;
  });
}

/** Makes every request for a WebGL context fail, as on a machine without WebGL. */
export async function blockWebGl(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext as (...a: unknown[]) => unknown;
    HTMLCanvasElement.prototype.getContext = function (
      this: HTMLCanvasElement,
      ...args: unknown[]
    ) {
      const type = args[0];
      if (type === 'webgl2' || type === 'webgl' || type === 'experimental-webgl') return null;
      return original.apply(this, args);
    } as typeof HTMLCanvasElement.prototype.getContext;
  });
}

function percentile(values: number[], p: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  if (sorted.length === 0) return Number.NaN;
  const at = p * (sorted.length - 1);
  const lo = Math.floor(at);
  const hi = Math.ceil(at);
  return (sorted[lo] ?? 0) + ((sorted[hi] ?? 0) - (sorted[lo] ?? 0)) * (at - lo);
}

/**
 * Luma (Rec. 709, on the sRGB bytes scaled 0..1) averaged over the central 3 x 3 pixels of every
 * cell of matrix plus quiet zone. Returns the 10th percentile of the light cells minus the 90th
 * percentile of the dark cells. Light cells include the quiet zone.
 */
export function contrastMeasure(img: Rgba, m: MatrixView): number {
  const cellsPerSide = m.size + 2 * QUIET_ZONE;
  const light: number[] = [];
  const dark: number[] = [];
  for (let row = 0; row < cellsPerSide; row++) {
    for (let col = 0; col < cellsPerSide; col++) {
      const cx = Math.floor(((col + 0.5) * img.width) / cellsPerSide);
      const cy = Math.floor(((row + 0.5) * img.height) / cellsPerSide);
      let sum = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const x = Math.min(img.width - 1, Math.max(0, cx + dx));
          const y = Math.min(img.height - 1, Math.max(0, cy + dy));
          const i = (y * img.width + x) * 4;
          sum +=
            (0.2126 * (img.data[i] ?? 0) +
              0.7152 * (img.data[i + 1] ?? 0) +
              0.0722 * (img.data[i + 2] ?? 0)) /
            255;
        }
      }
      const luma = sum / 9;
      const r = row - QUIET_ZONE;
      const c = col - QUIET_ZONE;
      const isDark =
        r >= 0 && c >= 0 && r < m.size && c < m.size && m.modules[r * m.size + c] === 1;
      (isDark ? dark : light).push(luma);
    }
  }
  return percentile(light, 0.1) - percentile(dark, 0.9);
}

/** The drawing buffer of the stage canvas, or null when the stage has no canvas. */
export function canvasBuffer(page: Page): Promise<{ width: number; height: number } | null> {
  return page.evaluate(() => {
    const c = document.querySelector('#stage canvas') as HTMLCanvasElement | null;
    return c ? { width: c.width, height: c.height } : null;
  });
}

// ---- page, panel and preset helpers -------------------------------------------------------

export const PRESET_IDS = [
  'plaster',
  'obsidian',
  'bronze',
  'cyanotype',
  'oxblood',
  'moonstone',
] as const;

export type PresetKey = (typeof PRESET_IDS)[number];

export const DESKTOP = { width: 1440, height: 900 };
export const LAPTOP = { width: 900, height: 700 };
export const PHONE = { width: 390, height: 844 };

export interface StoreView {
  content: Content;
  ecc: string;
  presetId: string;
  view: string;
  mode: string;
  renderGeneration: number;
  encoded:
    | { ok: true; payload: string; size: number; version: number }
    | { ok: false; code: string; message: string };
}

/** The parts of the store the tests look at, read through the test handle. */
export function storeView(page: Page): Promise<StoreView> {
  return page.evaluate(() => {
    const s = (window as unknown as WithHandle).__relief.store.get();
    return {
      content: s.content,
      ecc: s.ecc,
      presetId: s.presetId,
      view: s.view,
      mode: s.mode,
      renderGeneration: s.renderGeneration,
      encoded: s.encoded.ok
        ? {
            ok: true as const,
            payload: s.encoded.value.payload,
            size: s.encoded.value.size,
            version: s.encoded.value.version,
          }
        : { ok: false as const, code: s.encoded.error.code, message: s.encoded.error.message },
    };
  });
}

/** Turns any CSS colour into the `rgb(r, g, b)` text the browser computes for it. */
export function cssColour(page: Page, value: string): Promise<string> {
  return page.evaluate((v) => {
    const probe = document.createElement('span');
    probe.style.color = v;
    document.body.appendChild(probe);
    const out = getComputedStyle(probe).color;
    probe.remove();
    return out;
  }, value);
}

/** The computed background colour of the body, as `rgb(...)`. */
export function bodyBackground(page: Page): Promise<string> {
  return page.evaluate(() => getComputedStyle(document.body).backgroundColor);
}

/** The four page colours on the root, each normalised to `rgb(...)`. */
export function pageColours(page: Page): Promise<{
  background: string;
  text: string;
  muted: string;
  accent: string;
}> {
  return page.evaluate(() => {
    const root = getComputedStyle(document.documentElement);
    const norm = (name: string) => {
      const probe = document.createElement('span');
      probe.style.color = root.getPropertyValue(name).trim();
      document.body.appendChild(probe);
      const out = getComputedStyle(probe).color;
      probe.remove();
      return out;
    };
    return {
      background: norm('--page-background'),
      text: norm('--page-text'),
      muted: norm('--page-muted'),
      accent: norm('--page-accent'),
    };
  });
}

/** Types into the text field through the DOM, switching to the text tab first if needed. */
export async function typeText(page: Page, text: string): Promise<void> {
  if ((await page.locator('[data-content-type="text"]').getAttribute('aria-pressed')) !== 'true') {
    await page.locator('[data-content-type="text"]').click();
  }
  await page.locator('#content-text').fill(text);
}

/** Fills the Wi-Fi fields through the DOM, switching to the Wi-Fi tab first if needed. */
export async function typeWifi(
  page: Page,
  wifi: { ssid: string; password: string; security: 'WPA' | 'WEP' | 'NONE'; hidden: boolean },
): Promise<void> {
  if ((await page.locator('[data-content-type="wifi"]').getAttribute('aria-pressed')) !== 'true') {
    await page.locator('[data-content-type="wifi"]').click();
  }
  await page.locator('#wifi-security').selectOption(wifi.security);
  await page.locator('#wifi-ssid').fill(wifi.ssid);
  if (wifi.security !== 'NONE') await page.locator('#wifi-password').fill(wifi.password);
  await page.locator('#wifi-hidden').setChecked(wifi.hidden);
}

/** Hides every overlay of the page but keeps its layout, so only the stage's picture is left. */
export async function hideOverlays(page: Page): Promise<void> {
  await page.addStyleTag({
    content: 'header, #panel, #presets, .wall, #views, footer { visibility: hidden !important; }',
  });
}

/** The box around every pixel whose luma (0..1) is below `lumaMax`, or null when there is none. */
export function darkBounds(
  img: Rgba,
  lumaMax = 0.3,
): { x0: number; y0: number; x1: number; y1: number } | null {
  let x0 = img.width;
  let y0 = img.height;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      const i = (y * img.width + x) * 4;
      const luma =
        (0.2126 * (img.data[i] ?? 0) +
          0.7152 * (img.data[i + 1] ?? 0) +
          0.0722 * (img.data[i + 2] ?? 0)) /
        255;
      if (luma < lumaMax) {
        if (x < x0) x0 = x;
        if (y < y0) y0 = y;
        if (x > x1) x1 = x;
        if (y > y1) y1 = y;
      }
    }
  }
  return x1 < 0 ? null : { x0, y0, x1, y1 };
}

/** Side in pixels of the top view capture used for scan checks. */
export function captureSideFor(size: number): number {
  return Math.min(1024, Math.max(384, (size + 2 * QUIET_ZONE) * 8));
}

/** Mean colour of the pixels of a rectangle of an image. */
export function meanColour(
  img: Rgba,
  rect: { x: number; y: number; w: number; h: number },
): [number, number, number] {
  let r = 0;
  let g = 0;
  let b = 0;
  let n = 0;
  for (let y = rect.y; y < rect.y + rect.h; y++) {
    for (let x = rect.x; x < rect.x + rect.w; x++) {
      const i = (y * img.width + x) * 4;
      r += img.data[i] ?? 0;
      g += img.data[i + 1] ?? 0;
      b += img.data[i + 2] ?? 0;
      n++;
    }
  }
  return [r / n, g / n, b / n];
}

export function colourDistance(a: number[], b: number[]): number {
  return Math.hypot(
    (a[0] ?? 0) - (b[0] ?? 0),
    (a[1] ?? 0) - (b[1] ?? 0),
    (a[2] ?? 0) - (b[2] ?? 0),
  );
}

/** Overrides `navigator.webdriver` before any page script runs. */
export async function hideWebdriverFlag(page: Page): Promise<void> {
  await page.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false });
  });
}
