// Plain RGBA images for Node tests, where ImageData does not exist.

import type { QrMatrix } from '../../src/core/encode';
import { QUIET_ZONE } from '../../src/core/encode';
import { cells, isDark } from '../../src/core/matrix';

export interface Raster {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

export type Rgb = [number, number, number];

export function hex(color: string): Rgb {
  const n = Number.parseInt(color.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function makeImage(
  width: number,
  height: number,
  pixel: (x: number, y: number) => Rgb,
): Raster {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [r, g, b] = pixel(x, y);
      const i = (y * width + x) * 4;
      data[i] = r;
      data[i + 1] = g;
      data[i + 2] = b;
      data[i + 3] = 255;
    }
  }
  return { width, height, data };
}

/** The matrix with its quiet zone as a sizePx square, each pixel taking the colour of the cell it falls in. */
export function sampleMatrix(m: QrMatrix, sizePx: number, ink: string, paper: string): Raster {
  const c = cells(m);
  const inkRgb = hex(ink);
  const paperRgb = hex(paper);
  return makeImage(sizePx, sizePx, (x, y) => {
    const col = Math.floor((x * c) / sizePx) - QUIET_ZONE;
    const row = Math.floor((y * c) / sizePx) - QUIET_ZONE;
    return isDark(m, row, col) ? inkRgb : paperRgb;
  });
}

export function solid(sizePx: number, color: Rgb): Raster {
  return makeImage(sizePx, sizePx, () => color);
}

/** Box-filter reduction to a square of sizePx. */
export function boxDownscale(img: Raster, sizePx: number): Raster {
  return makeImage(sizePx, sizePx, (x, y) => {
    const x0 = Math.floor((x * img.width) / sizePx);
    const x1 = Math.max(x0 + 1, Math.ceil(((x + 1) * img.width) / sizePx));
    const y0 = Math.floor((y * img.height) / sizePx);
    const y1 = Math.max(y0 + 1, Math.ceil(((y + 1) * img.height) / sizePx));
    const sum = [0, 0, 0];
    let n = 0;
    for (let yy = y0; yy < y1; yy++) {
      for (let xx = x0; xx < x1; xx++) {
        const i = (yy * img.width + xx) * 4;
        sum[0] = (sum[0] ?? 0) + (img.data[i] ?? 0);
        sum[1] = (sum[1] ?? 0) + (img.data[i + 1] ?? 0);
        sum[2] = (sum[2] ?? 0) + (img.data[i + 2] ?? 0);
        n++;
      }
    }
    return [
      Math.round((sum[0] ?? 0) / n),
      Math.round((sum[1] ?? 0) / n),
      Math.round((sum[2] ?? 0) / n),
    ];
  });
}

export function asImageData(img: Raster): ImageData {
  return img as unknown as ImageData;
}
