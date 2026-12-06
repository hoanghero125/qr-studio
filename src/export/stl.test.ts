import { describe, expect, it } from 'vitest';
import { CORPUS } from '../../test/fixtures/corpus';
import {
  badNormals,
  boundingBox,
  degenerateTriangles,
  expectedTriangleCount,
  expectedVolume,
  headerIsAscii,
  headerText,
  heightGrid,
  parseStl,
  signedVolume,
  topHeights,
  unmatchedEdges,
} from '../../test/helpers/stl';
import { encodeQr, type QrMatrix } from '../core/encode';
import { cells } from '../core/matrix';
import { matrixToStl, stlDimensions } from './stl';

function matrixOf(payload: string, ecc: 'L' | 'M' | 'Q' | 'H' = 'M'): QrMatrix {
  const r = encodeQr(payload, ecc);
  if (!r.ok) throw new Error(r.error.code);
  return r.value;
}

function handMade(size: number, modules: number[]): QrMatrix {
  return {
    payload: 'hand-made',
    version: 1,
    ecc: 'L',
    size,
    modules: Uint8Array.from(modules),
    kinds: new Uint8Array(size * size),
  };
}

const round2 = (x: number) => Math.round(x * 100) / 100;

const SAMPLES: [string, QrMatrix][] = [
  ['short link', matrixOf(CORPUS[0]?.payload ?? '')],
  ['Wi-Fi', matrixOf(CORPUS[1]?.payload ?? '', 'H')],
  ['non-ASCII text', matrixOf(CORPUS[3]?.payload ?? '', 'L')],
  ['single dark module', handMade(1, [1])],
  ['two modules touching at a corner', handMade(2, [1, 0, 0, 1])],
  ['all dark', handMade(3, [1, 1, 1, 1, 1, 1, 1, 1, 1])],
  ['checkerboard', handMade(3, [1, 0, 1, 0, 1, 0, 1, 0, 1])],
];

describe('stlDimensions', () => {
  it('uses 1.6 mm modules for the largest code, 168 mm across', () => {
    const m = matrixOf('1'.repeat(2061), 'L');
    expect(cells(m)).toBe(105);
    const info = stlDimensions(m);
    expect(info.moduleMm).toBe(1.6);
    expect(info.edgeMm).toBeCloseTo(168, 6);
  });

  it('makes a small code about 80 mm across', () => {
    const m = matrixOf('HELLO');
    const info = stlDimensions(m);
    expect(Math.abs(info.edgeMm - 80)).toBeLessThanOrEqual(0.5);
    expect(info.moduleMm).toBe(round2(Math.max(1.6, 80 / cells(m))));
    expect(info.edgeMm).toBeCloseTo(cells(m) * info.moduleMm, 6);
  });

  it('is 3.2 mm tall by default: 2.0 base and 1.2 relief', () => {
    expect(stlDimensions(matrixOf('HELLO')).heightMm).toBeCloseTo(3.2, 9);
  });

  it('lets the options override module size, base and relief', () => {
    const m = matrixOf('HELLO');
    const info = stlDimensions(m, { moduleMm: 2, baseMm: 1, reliefMm: 0.5 });
    expect(info.moduleMm).toBe(2);
    expect(info.edgeMm).toBeCloseTo(cells(m) * 2, 6);
    expect(info.heightMm).toBeCloseTo(1.5, 9);
  });

  for (const [name, m] of SAMPLES) {
    it(`counts the triangles that matrixToStl writes: ${name}`, () => {
      expect(stlDimensions(m).triangles).toBe(expectedTriangleCount(m));
      expect(parseStl(matrixToStl(m)).declaredCount).toBe(stlDimensions(m).triangles);
    });
  }
});

describe('matrixToStl', () => {
  describe('file format', () => {
    const m = matrixOf('https://example.com/relief');
    const bytes = matrixToStl(m);
    const stl = parseStl(bytes);

    it('has an 80-byte ASCII header that starts with the tool name and not with "solid"', () => {
      expect(headerIsAscii(stl)).toBe(true);
      expect(headerText(stl).startsWith('Relief QR, units mm')).toBe(true);
      expect(headerText(stl).trimStart().toLowerCase().startsWith('solid')).toBe(false);
    });

    it('declares as many triangles as stlDimensions says', () => {
      expect(stl.declaredCount).toBe(stlDimensions(m).triangles);
    });

    it('is exactly 84 + 50 bytes per triangle long', () => {
      expect(bytes.length).toBe(84 + 50 * stl.declaredCount);
      expect(stl.triangles).toHaveLength(stl.declaredCount);
    });

    it('writes a zero attribute word for every triangle', () => {
      expect(stl.triangles.every((t) => t.attribute === 0)).toBe(true);
    });

    it('is the same bytes every time', () => {
      expect(matrixToStl(m)).toEqual(bytes);
    });
  });

  for (const [name, m] of SAMPLES) {
    describe(`mesh of ${name}`, () => {
      const info = stlDimensions(m);
      const stl = parseStl(matrixToStl(m));

      it('has the triangle count of 4 C^2 + 8 C + 2 D', () => {
        expect(stl.declaredCount).toBe(expectedTriangleCount(m));
      });

      it('is closed: every directed edge has its reverse the same number of times', () => {
        expect(unmatchedEdges(stl)).toBe(0);
      });

      it('has no degenerate triangle', () => {
        expect(degenerateTriangles(stl)).toBe(0);
      });

      it('has unit normals that agree with the counter-clockwise winding', () => {
        expect(badNormals(stl)).toBe(0);
      });

      it('has the volume of the base plus the raised modules, within 0.001%', () => {
        const expected = expectedVolume(m, info.moduleMm, 2.0, 1.2);
        expect(Math.abs(signedVolume(stl) - expected) / expected).toBeLessThan(1e-5);
      });

      it('fits the box from the origin to the edge length and 3.2 mm', () => {
        const { min, max } = boundingBox(stl);
        const tol = 1e-4;
        expect(Math.abs(min[0])).toBeLessThan(tol);
        expect(Math.abs(min[1])).toBeLessThan(tol);
        expect(Math.abs(min[2])).toBeLessThan(tol);
        expect(Math.abs(max[0] - info.edgeMm)).toBeLessThan(tol);
        expect(Math.abs(max[1] - info.edgeMm)).toBeLessThan(tol);
        expect(Math.abs(max[2] - 3.2)).toBeLessThan(tol);
      });

      it('raises exactly the dark modules, row 0 at the +Y edge and column 0 at x = 0', () => {
        const c = cells(m);
        const heights = topHeights(stl, c, info.moduleMm);
        const grid = heightGrid(m);
        let wrong = 0;
        for (let row = 0; row < c; row++) {
          for (let col = 0; col < c; col++) {
            const expected = grid[row]?.[col] === 1 ? 3.2 : 2.0;
            if (Math.abs((heights[row]?.[col] ?? Number.NaN) - expected) > 1e-4) wrong++;
          }
        }
        expect(wrong).toBe(0);
      });
    });
  }

  it('is sound for the largest code too', () => {
    const m = matrixOf('1'.repeat(2061), 'L');
    const stl = parseStl(matrixToStl(m));
    expect(stl.declaredCount).toBe(expectedTriangleCount(m));
    expect(unmatchedEdges(stl)).toBe(0);
    expect(degenerateTriangles(stl)).toBe(0);
    const expected = expectedVolume(m, 1.6, 2.0, 1.2);
    expect(Math.abs(signedVolume(stl) - expected) / expected).toBeLessThan(1e-5);
    expect(Math.abs(boundingBox(stl).max[0] - 168)).toBeLessThan(1e-3);
  }, 60_000);

  it('follows the options for module size, base and relief', () => {
    const m = matrixOf('HELLO');
    const opts = { moduleMm: 2, baseMm: 1, reliefMm: 0.5 };
    const stl = parseStl(matrixToStl(m, opts));
    const info = stlDimensions(m, opts);
    expect(stl.declaredCount).toBe(info.triangles);
    expect(unmatchedEdges(stl)).toBe(0);
    const expected = expectedVolume(m, 2, 1, 0.5);
    expect(Math.abs(signedVolume(stl) - expected) / expected).toBeLessThan(1e-5);
    const { max } = boundingBox(stl);
    expect(Math.abs(max[0] - info.edgeMm)).toBeLessThan(1e-4);
    expect(Math.abs(max[2] - 1.5)).toBeLessThan(1e-4);
  });
});
