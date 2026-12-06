import type { QrMatrix } from '../core/encode';
import { cells } from '../core/matrix';
import { measureContrast } from './contrast';
import type { DecodeResult } from './decoder';

export type ScanVerdict = 'pass' | 'marginal' | 'fail';

export interface ScanResult {
  verdict: ScanVerdict;
  decodedText: string | null; // from the full-size decode
  fullSize: boolean; // full-size capture decoded to exactly the payload bytes
  stress: boolean; // reduced-size image decoded to exactly the payload bytes
  contrast: number; // measureContrast on the full-size capture
  elapsedMs: number;
}

export const CHECK_PX_PER_CELL = 8;
export const STRESS_PX_PER_CELL = 4;
export const MIN_CONTRAST = 0.4;

export interface ScanDeps {
  decode?: (image: ImageData) => Promise<DecodeResult | null>;
  downscale?: (image: ImageData, sizePx: number) => ImageData;
}

export function checkSizePx(m: QrMatrix): number {
  return Math.min(1024, Math.max(384, cells(m) * CHECK_PX_PER_CELL));
}

export function stressSizePx(m: QrMatrix): number {
  return cells(m) * STRESS_PX_PER_CELL;
}

export function scanVerdict(fullSize: boolean, stress: boolean, contrast: number): ScanVerdict {
  if (!fullSize) return 'fail';
  return stress && contrast >= MIN_CONTRAST ? 'pass' : 'marginal';
}

function defaultDownscale(image: ImageData, sizePx: number): ImageData {
  const source = document.createElement('canvas');
  source.width = image.width;
  source.height = image.height;
  source.getContext('2d')?.putImageData(image, 0, 0);
  const target = document.createElement('canvas');
  target.width = sizePx;
  target.height = sizePx;
  const ctx = target.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('No 2D canvas for the scan check');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, sizePx, sizePx);
  return ctx.getImageData(0, 0, sizePx, sizePx);
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

/** Reads the picture back the way a phone would: once at full size, once reduced. */
export async function checkScan(
  capture: (sizePx: number) => ImageData,
  matrix: QrMatrix,
  deps: ScanDeps = {},
): Promise<ScanResult> {
  const started = performance.now();
  const decode = deps.decode ?? (async (image) => (await import('./decoder')).decodeQr(image));
  const downscale = deps.downscale ?? defaultDownscale;
  const expected = new TextEncoder().encode(matrix.payload);

  const full = capture(checkSizePx(matrix));
  const fullDecoded = await decode(full);
  const fullSize = fullDecoded !== null && sameBytes(fullDecoded.bytes, expected);
  const stressDecoded = await decode(downscale(full, stressSizePx(matrix)));
  const stress = stressDecoded !== null && sameBytes(stressDecoded.bytes, expected);
  const contrast = measureContrast(full, matrix);

  return {
    verdict: scanVerdict(fullSize, stress, contrast),
    decodedText: fullDecoded?.text ?? null,
    fullSize,
    stress,
    contrast,
    elapsedMs: Math.max(0, performance.now() - started),
  };
}
