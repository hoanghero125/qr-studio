import { describe, expect, it } from 'vitest';
import { asImageData, makeImage, sampleMatrix } from '../../test/helpers/image';
import { encodeQr, type QrMatrix, QUIET_ZONE } from '../core/encode';
import { cells } from '../core/matrix';
import { measureContrast } from './contrast';

function matrixOf(payload: string): QrMatrix {
  const r = encodeQr(payload, 'M');
  if (!r.ok) throw new Error(r.error.code);
  return r.value;
}

const luma = (r: number, g: number, b: number) => (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;

/** A hand-made matrix: 2 x 2 modules, the diagonal dark, so 10 x 10 cells with the quiet zone. */
const TINY: QrMatrix = {
  payload: 'tiny',
  version: 1,
  ecc: 'L',
  size: 2,
  modules: Uint8Array.from([1, 0, 0, 1]),
  kinds: new Uint8Array(4),
};

/** A picture of the matrix, 4 px per cell, where `colour(row, col)` is the grey byte of each cell. */
function greyCells(m: QrMatrix, grey: (row: number, col: number, dark: boolean) => number) {
  const c = cells(m);
  const px = 4;
  return makeImage(c * px, c * px, (x, y) => {
    const row = Math.floor(y / px);
    const col = Math.floor(x / px);
    const r = row - QUIET_ZONE;
    const k = col - QUIET_ZONE;
    const dark = r >= 0 && k >= 0 && r < m.size && k < m.size && m.modules[r * m.size + k] === 1;
    const g = grey(row, col, dark);
    return [g, g, g];
  });
}

describe('measureContrast', () => {
  const m = matrixOf('HELLO');

  it('is 1 for pure black on pure white', () => {
    const img = sampleMatrix(m, cells(m) * 8, '#000000', '#FFFFFF');
    expect(measureContrast(asImageData(img), m)).toBeCloseTo(1, 6);
  });

  it('matches the hand-computed value for #1F1E1C on #F1EEE8', () => {
    const img = sampleMatrix(m, cells(m) * 8, '#1F1E1C', '#F1EEE8');
    const expected = luma(0xf1, 0xee, 0xe8) - luma(0x1f, 0x1e, 0x1c);
    expect(measureContrast(asImageData(img), m)).toBeCloseTo(expected, 6);
  });

  it('is 0 for an image of one colour', () => {
    const img = makeImage(cells(m) * 8, cells(m) * 8, () => [120, 130, 140]);
    expect(measureContrast(asImageData(img), m)).toBeCloseTo(0, 9);
  });

  it('is negative when the code is lighter than its paper', () => {
    const img = sampleMatrix(m, cells(m) * 8, '#FFFFFF', '#000000');
    expect(measureContrast(asImageData(img), m)).toBeCloseTo(-1, 6);
  });

  it('is not changed by a bright stray pixel in each dark cell outside its central 3 x 3', () => {
    const px = 8;
    const c = cells(m);
    const clean = sampleMatrix(m, c * px, '#000000', '#FFFFFF');
    const noisy = {
      width: clean.width,
      height: clean.height,
      data: new Uint8ClampedArray(clean.data),
    };
    for (let row = 0; row < m.size; row++) {
      for (let col = 0; col < m.size; col++) {
        if (m.modules[row * m.size + col] !== 1) continue;
        // the cell's own top-left pixel; its centre pixel is at offset 4, the 3 x 3 spans 3..5
        const x = (col + QUIET_ZONE) * px;
        const y = (row + QUIET_ZONE) * px;
        const i = (y * noisy.width + x) * 4;
        noisy.data[i] = 255;
        noisy.data[i + 1] = 255;
        noisy.data[i + 2] = 255;
      }
    }
    expect(measureContrast(asImageData(noisy), m)).toBeCloseTo(
      measureContrast(asImageData(clean), m),
      9,
    );
  });

  it('averages the central 3 x 3 pixels of a cell', () => {
    // every dark cell has one white centre pixel among nine: its mean luma is 1/9
    const px = 8;
    const c = cells(m);
    const base = sampleMatrix(m, c * px, '#000000', '#FFFFFF');
    const img = { width: base.width, height: base.height, data: new Uint8ClampedArray(base.data) };
    for (let row = 0; row < m.size; row++) {
      for (let col = 0; col < m.size; col++) {
        if (m.modules[row * m.size + col] !== 1) continue;
        const cx = Math.floor(((col + QUIET_ZONE + 0.5) * img.width) / c);
        const cy = Math.floor(((row + QUIET_ZONE + 0.5) * img.height) / c);
        const i = (cy * img.width + cx) * 4;
        img.data[i] = 255;
        img.data[i + 1] = 255;
        img.data[i + 2] = 255;
      }
    }
    expect(measureContrast(asImageData(img), m)).toBeCloseTo(1 - 1 / 9, 6);
  });

  it('works for images that are not a multiple of the cell count', () => {
    for (const size of [cells(m) * 3 + 1, 250, 333]) {
      const img = sampleMatrix(m, size, '#000000', '#FFFFFF');
      expect(measureContrast(asImageData(img), m), `size ${size}`).toBeCloseTo(1, 6);
    }
  });

  it('works for a large code', () => {
    const big = matrixOf('1'.repeat(1200));
    const img = sampleMatrix(big, 1000, '#102030', '#F0E0D0');
    const expected = luma(0xf0, 0xe0, 0xd0) - luma(0x10, 0x20, 0x30);
    expect(measureContrast(asImageData(img), big)).toBeCloseTo(expected, 6);
  });

  it('interpolates linearly between ranks, with the quiet zone among the light cells', () => {
    // The two dark cells are grey 51 and 102: P90 of two values is 0.2 + 0.9 * 0.2 = 0.38.
    // Of the 98 light cells ten are grey 153 and the rest 255: rank 9.7 lies between the
    // 10th (0.6) and the 11th (1.0), so P10 is 0.6 + 0.7 * 0.4 = 0.88.
    const dim = new Set<string>();
    for (let row = 0; row < 10 && dim.size < 10; row++) {
      for (let col = 0; col < 10 && dim.size < 10; col++) {
        const r = row - QUIET_ZONE;
        const k = col - QUIET_ZONE;
        const dark = r >= 0 && k >= 0 && r < 2 && k < 2 && TINY.modules[r * 2 + k] === 1;
        if (!dark) dim.add(`${row},${col}`);
      }
    }
    const picture = greyCells(TINY, (row, col, dark) => {
      if (dark) return row === QUIET_ZONE ? 51 : 102;
      return dim.has(`${row},${col}`) ? 153 : 255;
    });
    expect(measureContrast(asImageData(picture), TINY)).toBeCloseTo(0.88 - 0.38, 6);
  });
});
