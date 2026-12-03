import { type QrMatrix, QUIET_ZONE } from './encode';

export function isDark(m: QrMatrix, row: number, col: number): boolean {
  if (row < 0 || col < 0 || row >= m.size || col >= m.size) return false;
  return m.modules[row * m.size + col] === 1;
}

export function cells(m: QrMatrix): number {
  return m.size + 2 * QUIET_ZONE;
}

export function darkCount(m: QrMatrix): number {
  let n = 0;
  for (const v of m.modules) n += v;
  return n;
}

function parseHex(color: string): [number, number, number] {
  const n = Number.parseInt(color.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Plain raster, quiet zone included, for tests and the flat capture. RGBA, row-major. */
export function rasterize(
  m: QrMatrix,
  pxPerCell: number,
  ink: string,
  paper: string,
): { width: number; height: number; data: Uint8ClampedArray } {
  const width = cells(m) * pxPerCell;
  const data = new Uint8ClampedArray(width * width * 4);
  const inkRgb = parseHex(ink);
  const paperRgb = parseHex(paper);
  for (let y = 0; y < width; y++) {
    const row = Math.floor(y / pxPerCell) - QUIET_ZONE;
    for (let x = 0; x < width; x++) {
      const col = Math.floor(x / pxPerCell) - QUIET_ZONE;
      const [r, g, b] = isDark(m, row, col) ? inkRgb : paperRgb;
      const i = (y * width + x) * 4;
      data[i] = r;
      data[i + 1] = g;
      data[i + 2] = b;
      data[i + 3] = 255;
    }
  }
  return { width, height: width, data };
}
