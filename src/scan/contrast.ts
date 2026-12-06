import { type QrMatrix, QUIET_ZONE } from '../core/encode';
import { cells, isDark } from '../core/matrix';

/** Rec. 709 luma of one pixel, bytes scaled to 0..1. */
function luma(data: Uint8ClampedArray, i: number): number {
  return (
    (0.2126 * (data[i] ?? 0) + 0.7152 * (data[i + 1] ?? 0) + 0.0722 * (data[i + 2] ?? 0)) / 255
  );
}

/** Value at percentile p (0..1) of an ascending list, interpolating linearly between ranks. */
function percentile(sorted: number[], p: number): number {
  const rank = p * (sorted.length - 1);
  const lo = Math.floor(rank);
  const hi = Math.min(lo + 1, sorted.length - 1);
  const a = sorted[lo] ?? 0;
  const b = sorted[hi] ?? 0;
  return a + (b - a) * (rank - lo);
}

/** Light-cell 10th percentile minus dark-cell 90th percentile of the luma at each cell's centre
 *  (mean of the central 3 x 3 pixels). The quiet zone counts as light. */
export function measureContrast(image: ImageData, m: QrMatrix): number {
  const c = cells(m);
  const { width, height, data } = image;
  const clamp = (v: number, max: number) => Math.min(Math.max(v, 0), max - 1);
  /** The centre pixel and its neighbours, kept inside the cell when a cell is only a few pixels wide. */
  const span = (index: number, size: number) => {
    const centre = clamp(Math.floor(((index + 0.5) * size) / c), size);
    const lo = Math.max(centre - 1, clamp(Math.ceil((index * size) / c), size));
    const hi = Math.min(centre + 1, clamp(Math.ceil(((index + 1) * size) / c) - 1, size));
    return [Math.min(lo, centre), Math.max(hi, centre)] as const;
  };
  const dark: number[] = [];
  const light: number[] = [];
  for (let row = 0; row < c; row++) {
    const [y0, y1] = span(row, height);
    for (let col = 0; col < c; col++) {
      const [x0, x1] = span(col, width);
      let sum = 0;
      let n = 0;
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          sum += luma(data, (y * width + x) * 4);
          n++;
        }
      }
      (isDark(m, row - QUIET_ZONE, col - QUIET_ZONE) ? dark : light).push(sum / n);
    }
  }
  dark.sort((a, b) => a - b);
  light.sort((a, b) => a - b);
  return percentile(light, 0.1) - percentile(dark, 0.9);
}
