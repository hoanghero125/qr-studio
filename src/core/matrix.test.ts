import { describe, expect, it } from 'vitest';
import { encodeQr, type QrMatrix, QUIET_ZONE } from './encode';
import { cells, darkCount, isDark, rasterize } from './matrix';

// A hand-made 3x3 matrix: the helpers only look at size and modules.
function smallMatrix(): QrMatrix {
  return {
    payload: 'x',
    version: 1,
    ecc: 'M',
    size: 3,
    modules: Uint8Array.from([1, 0, 1, 0, 1, 1, 0, 0, 1]),
    kinds: new Uint8Array(9),
  };
}

function realMatrix(): QrMatrix {
  const r = encodeQr('https://example.com', 'M');
  if (!r.ok) throw new Error(`encode failed: ${r.error.code}`);
  return r.value;
}

function rgbAt(img: { width: number; data: Uint8ClampedArray }, x: number, y: number) {
  const i = (y * img.width + x) * 4;
  return [img.data[i], img.data[i + 1], img.data[i + 2], img.data[i + 3]];
}

describe('isDark', () => {
  it('is true exactly where modules holds 1', () => {
    const m = smallMatrix();
    for (let row = 0; row < m.size; row++) {
      for (let col = 0; col < m.size; col++) {
        expect(isDark(m, row, col)).toBe(m.modules[row * m.size + col] === 1);
      }
    }
  });

  it('is row-major: row 1, col 2 is index 5', () => {
    expect(isDark(smallMatrix(), 1, 2)).toBe(true);
    expect(isDark(smallMatrix(), 2, 1)).toBe(false);
  });

  it('is false for negative rows and columns', () => {
    const m = smallMatrix();
    expect(isDark(m, -1, 0)).toBe(false);
    expect(isDark(m, 0, -1)).toBe(false);
    expect(isDark(m, -1, -1)).toBe(false);
  });

  it('is false for rows and columns past the end, even when the flat index is in range', () => {
    const m = smallMatrix();
    expect(isDark(m, 3, 0)).toBe(false);
    expect(isDark(m, 0, 3)).toBe(false);
    // (1, -1) would wrap to flat index 2, which is dark, if bounds were not checked
    expect(isDark(m, 1, -1)).toBe(false);
    expect(isDark(m, 100, 100)).toBe(false);
  });
});

describe('cells', () => {
  it('is the size plus the quiet zone on both sides', () => {
    const m = realMatrix();
    expect(cells(m)).toBe(m.size + 2 * QUIET_ZONE);
    expect(cells(smallMatrix())).toBe(3 + 8);
  });
});

describe('darkCount', () => {
  it('counts the 1s of a hand-made matrix', () => {
    expect(darkCount(smallMatrix())).toBe(5);
  });

  it('counts the 1s of an encoded matrix', () => {
    const m = realMatrix();
    let ones = 0;
    for (const v of m.modules) if (v === 1) ones++;
    expect(darkCount(m)).toBe(ones);
    expect(ones).toBeGreaterThan(0);
  });
});

describe('rasterize', () => {
  const ink = '#102030';
  const paper = '#f0e0d0';
  const inkRgb = [0x10, 0x20, 0x30, 255];
  const paperRgb = [0xf0, 0xe0, 0xd0, 255];

  it('returns a square image of cells times pixels per cell', () => {
    const m = smallMatrix();
    const img = rasterize(m, 3, ink, paper);
    expect(img.width).toBe(cells(m) * 3);
    expect(img.height).toBe(cells(m) * 3);
  });

  it('returns RGBA data in a Uint8ClampedArray of width * height * 4', () => {
    const img = rasterize(smallMatrix(), 3, ink, paper);
    expect(img.data).toBeInstanceOf(Uint8ClampedArray);
    expect(img.data.length).toBe(img.width * img.height * 4);
  });

  it('has alpha 255 everywhere', () => {
    const img = rasterize(smallMatrix(), 2, ink, paper);
    for (let i = 3; i < img.data.length; i += 4) expect(img.data[i]).toBe(255);
  });

  it('paints every pixel of the quiet zone with paper', () => {
    const m = smallMatrix();
    const px = 3;
    const img = rasterize(m, px, ink, paper);
    const q = QUIET_ZONE * px;
    for (let y = 0; y < img.height; y++) {
      for (let x = 0; x < img.width; x++) {
        const inside = x >= q && x < img.width - q && y >= q && y < img.height - q;
        if (!inside) expect(rgbAt(img, x, y)).toEqual(paperRgb);
      }
    }
  });

  it('paints every pixel of each module block with ink or paper', () => {
    const m = smallMatrix();
    const px = 3;
    const img = rasterize(m, px, ink, paper);
    for (let row = 0; row < m.size; row++) {
      for (let col = 0; col < m.size; col++) {
        const expected = isDark(m, row, col) ? inkRgb : paperRgb;
        for (let dy = 0; dy < px; dy++) {
          for (let dx = 0; dx < px; dx++) {
            const x = (col + QUIET_ZONE) * px + dx;
            const y = (row + QUIET_ZONE) * px + dy;
            expect(rgbAt(img, x, y)).toEqual(expected);
          }
        }
      }
    }
  });

  it('puts module (0, 0) at the top left of the matrix area, not mirrored', () => {
    const m = smallMatrix();
    const img = rasterize(m, 1, ink, paper);
    expect(rgbAt(img, QUIET_ZONE, QUIET_ZONE)).toEqual(inkRgb);
    expect(rgbAt(img, QUIET_ZONE + 1, QUIET_ZONE)).toEqual(paperRgb);
    expect(rgbAt(img, QUIET_ZONE + 2, QUIET_ZONE)).toEqual(inkRgb);
  });

  it('agrees with isDark for an encoded matrix', () => {
    const m = realMatrix();
    const px = 2;
    const img = rasterize(m, px, '#000000', '#ffffff');
    expect(img.width).toBe(cells(m) * px);
    for (let row = 0; row < m.size; row++) {
      for (let col = 0; col < m.size; col++) {
        const x = (col + QUIET_ZONE) * px;
        const y = (row + QUIET_ZONE) * px;
        expect(rgbAt(img, x, y)[0]).toBe(isDark(m, row, col) ? 0 : 255);
      }
    }
  });
});
