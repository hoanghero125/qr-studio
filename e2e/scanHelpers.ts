import type { Page } from '@playwright/test';
import type { AppContext } from '../src/app/store';
import type { Content } from '../src/core/content';
import type { Ecc } from '../src/core/encode';
import { type Rgba, reliefWait, waitSettled } from './helpers';

type WithHandle = { __relief: AppContext };

export type Verdict = 'pass' | 'marginal' | 'fail';

// The project has no Node type definitions, so the one Node module needed is typed here.
const FS_MODULE = 'node:fs/promises';
type Fs = {
  readFile(path: string): Promise<Uint8Array>;
  readdir(path: string): Promise<string[]>;
};

export async function fs(): Promise<Fs> {
  return (await import(FS_MODULE)) as Fs;
}

export async function readBytes(path: string): Promise<Uint8Array> {
  return (await fs()).readFile(path);
}

export async function readText(path: string): Promise<string> {
  return new TextDecoder().decode(await readBytes(path));
}

export function cwd(): string {
  const p = (globalThis as { process?: { cwd(): string } }).process;
  if (!p) throw new Error('no process');
  return p.cwd();
}

export const WAIT_FINAL_TIMEOUT = 120_000;

/** Sets the content (and optionally the level) through the handle. */
export async function setPayload(page: Page, text: string, ecc?: Ecc): Promise<void> {
  await page.evaluate(
    ({ text, ecc }) => {
      const store = (window as unknown as WithHandle).__relief.store;
      store.set(
        ecc ? { content: { type: 'text', text }, ecc } : { content: { type: 'text', text } },
      );
    },
    { text, ecc },
  );
}

export async function setContentRaw(page: Page, content: Content): Promise<void> {
  await page.evaluate((c) => {
    (window as unknown as WithHandle).__relief.store.set({ content: c });
  }, content);
}

/** Puts the content into a real error: a Wi-Fi network without a name. */
export async function setContentError(page: Page): Promise<void> {
  await setContentRaw(page, {
    type: 'wifi',
    ssid: '',
    password: '',
    security: 'WPA',
    hidden: false,
  });
}

/**
 * Changes the content and waits for it properly: the render generation rises, the stage settles,
 * and the check of that generation reaches a verdict.
 */
export async function setContentAndSettle(page: Page, content: Content): Promise<void> {
  const before = await renderGeneration(page);
  await setContentRaw(page, content);
  await waitGenerationAbove(page, before);
  await waitSettled(page);
  await waitFinal(page);
}

export function renderGeneration(page: Page): Promise<number> {
  return page.evaluate(
    () => (window as unknown as WithHandle).__relief.store.get().renderGeneration,
  );
}

/** Waits for a rise of renderGeneration above `after`. */
export async function waitGenerationAbove(page: Page, after: number): Promise<void> {
  await page.waitForFunction(
    (n) => (window as unknown as WithHandle).__relief.store.get().renderGeneration > n,
    after,
    { timeout: reliefWait(WAIT_FINAL_TIMEOUT) },
  );
}

export interface StatusSnapshot {
  status: string | null;
  text: string;
  contrast: number | null;
  generation: string | null;
  storeGeneration: number;
}

export function statusSnapshot(page: Page): Promise<StatusSnapshot> {
  return page.evaluate(() => {
    const el = document.querySelector('#scan-status') as HTMLElement;
    const contrast = el.getAttribute('data-contrast');
    return {
      status: el.getAttribute('data-status'),
      text: el.textContent ?? '',
      contrast: contrast === null ? null : Number(contrast),
      generation: el.getAttribute('data-generation'),
      storeGeneration: (window as unknown as WithHandle).__relief.store.get().renderGeneration,
    };
  });
}

/**
 * Waits until the check shown belongs to the current render generation and has a verdict.
 * Returns what was shown at that moment.
 */
export async function waitFinal(page: Page): Promise<StatusSnapshot> {
  await page.waitForFunction(
    () => {
      const el = document.querySelector('#scan-status') as HTMLElement | null;
      if (!el) return false;
      const status = el.getAttribute('data-status');
      const generation = (window as unknown as WithHandle).__relief.store.get().renderGeneration;
      return (
        (status === 'pass' || status === 'marginal' || status === 'fail') &&
        el.getAttribute('data-generation') === String(generation)
      );
    },
    undefined,
    { timeout: reliefWait(WAIT_FINAL_TIMEOUT) },
  );
  return statusSnapshot(page);
}

/** Changes the content and waits for the verdict of the new render generation. */
export async function setPayloadAndWait(
  page: Page,
  text: string,
  ecc?: Ecc,
): Promise<StatusSnapshot> {
  const before = await renderGeneration(page);
  await setPayload(page, text, ecc);
  await waitGenerationAbove(page, before);
  return waitFinal(page);
}

export type Capture = 'blank' | 'low-contrast';

/**
 * Replaces captureTop of the current renderer with one that returns a blank picture, or the
 * matrix in two greys close together (it still decodes, but with little contrast).
 */
export async function forceCapture(page: Page, kind: Capture): Promise<void> {
  await page.evaluate((kind) => {
    const ctx = (window as unknown as WithHandle).__relief;
    const renderer = ctx.getRenderer() as unknown as { captureTop: (n: number) => ImageData };
    renderer.captureTop = (sizePx: number) => {
      const data = new Uint8ClampedArray(sizePx * sizePx * 4).fill(255);
      const encoded = ctx.store.get().encoded;
      if (kind === 'low-contrast' && encoded.ok) {
        const m = encoded.value;
        const c = m.size + 8;
        for (let y = 0; y < sizePx; y++) {
          const row = Math.floor((y * c) / sizePx) - 4;
          for (let x = 0; x < sizePx; x++) {
            const col = Math.floor((x * c) / sizePx) - 4;
            const dark =
              row >= 0 &&
              col >= 0 &&
              row < m.size &&
              col < m.size &&
              m.modules[row * m.size + col] === 1;
            const g = dark ? 0x88 : 0xdd;
            const i = (y * sizePx + x) * 4;
            data[i] = g;
            data[i + 1] = g;
            data[i + 2] = g;
          }
        }
      }
      return new ImageData(data, sizePx, sizePx);
    };
  }, kind);
}

export interface Downloaded {
  name: string;
  bytes: Uint8Array;
}

/** Clicks a download button and reads the file the browser saved. */
export async function download(page: Page, buttonId: string): Promise<Downloaded> {
  const [event] = await Promise.all([
    page.waitForEvent('download', { timeout: reliefWait(60_000) }),
    page.locator(`#${buttonId}`).click(),
  ]);
  const path = await event.path();
  return { name: event.suggestedFilename(), bytes: await readBytes(path) };
}

function toBase64(bytes: Uint8Array): string {
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(text);
}

function fromBase64(b64: string): Uint8ClampedArray {
  const binary = atob(b64);
  const out = new Uint8ClampedArray(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

export const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

export function hasPngSignature(bytes: Uint8Array): boolean {
  return PNG_SIGNATURE.every((b, i) => bytes[i] === b);
}

/** Width and height from the IHDR chunk. */
export function pngSize(bytes: Uint8Array): { width: number; height: number } {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return { width: view.getUint32(16), height: view.getUint32(20) };
}

/**
 * The PNG decoded by the browser and drawn, without smoothing, into a square of `targetPx`.
 * `naturalWidth` and `naturalHeight` are those of the file.
 */
export async function decodePngInPage(
  page: Page,
  png: Uint8Array,
  targetPx: number,
): Promise<Rgba & { naturalWidth: number; naturalHeight: number }> {
  const raw = await page.evaluate(
    async ({ b64, target }) => {
      const img = new Image();
      img.src = `data:image/png;base64,${b64}`;
      await img.decode();
      const canvas = document.createElement('canvas');
      canvas.width = target;
      canvas.height = target;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('no 2d context');
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(img, 0, 0, target, target);
      const data = ctx.getImageData(0, 0, target, target);
      const bytes = new Uint8Array(data.data.buffer, data.data.byteOffset, data.data.byteLength);
      let text = '';
      for (let i = 0; i < bytes.length; i += 0x8000) {
        text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      }
      return {
        naturalWidth: img.naturalWidth,
        naturalHeight: img.naturalHeight,
        width: data.width,
        height: data.height,
        b64: btoa(text),
      };
    },
    { b64: toBase64(png), target: targetPx },
  );
  return {
    naturalWidth: raw.naturalWidth,
    naturalHeight: raw.naturalHeight,
    width: raw.width,
    height: raw.height,
    data: fromBase64(raw.b64),
  };
}

/** The SVG text drawn as an image (through a blob URL) onto a canvas of `targetPx`, as RGBA. */
export async function decodeSvgInPage(page: Page, svg: string, targetPx: number): Promise<Rgba> {
  const raw = await page.evaluate(
    async ({ text, target }) => {
      const url = URL.createObjectURL(new Blob([text], { type: 'image/svg+xml' }));
      try {
        const img = new Image();
        img.src = url;
        await img.decode();
        const canvas = document.createElement('canvas');
        canvas.width = target;
        canvas.height = target;
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('no 2d context');
        ctx.drawImage(img, 0, 0, target, target);
        const data = ctx.getImageData(0, 0, target, target);
        const bytes = new Uint8Array(data.data.buffer, data.data.byteOffset, data.data.byteLength);
        let out = '';
        for (let i = 0; i < bytes.length; i += 0x8000) {
          out += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
        }
        return { width: data.width, height: data.height, b64: btoa(out) };
      } finally {
        URL.revokeObjectURL(url);
      }
    },
    { text: svg, target: targetPx },
  );
  return { width: raw.width, height: raw.height, data: fromBase64(raw.b64) };
}

/** Records every change of the status line and the download buttons from now on, in `window.__trace`. */
export async function startTrace(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as {
      __trace: { status: string | null; text: string; disabled: boolean[] }[];
    };
    w.__trace = [];
    const status = document.querySelector('#scan-status') as HTMLElement;
    const buttons = ['download-png', 'download-svg', 'download-stl'].map(
      (id) => document.getElementById(id) as HTMLButtonElement,
    );
    const record = () =>
      w.__trace.push({
        status: status.getAttribute('data-status'),
        text: status.textContent ?? '',
        disabled: buttons.map((b) => b.disabled),
      });
    new MutationObserver(record).observe(document.querySelector('main') as HTMLElement, {
      attributes: true,
      childList: true,
      characterData: true,
      subtree: true,
    });
  });
}

export function readTrace(
  page: Page,
): Promise<{ status: string | null; text: string; disabled: boolean[] }[]> {
  return page.evaluate(
    () =>
      (
        window as unknown as {
          __trace: { status: string | null; text: string; disabled: boolean[] }[];
        }
      ).__trace,
  );
}

export const CSP =
  "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'none'";

/** Every console message of any type, collected from now on. */
export function collectConsole(page: Page): string[] {
  const messages: string[] = [];
  page.on('console', (m) => messages.push(m.text()));
  page.on('pageerror', (e) => messages.push(e.message));
  return messages;
}
