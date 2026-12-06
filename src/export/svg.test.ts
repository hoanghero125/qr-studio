import { describe, expect, it } from 'vitest';
import { CORPUS } from '../../test/fixtures/corpus';
import { forbiddenContent, gridMismatches, parseSvg } from '../../test/helpers/svg';
import { encodeQr, type QrMatrix } from '../core/encode';
import { cells } from '../core/matrix';
import { matrixToSvg } from './svg';

const COLORS = { ink: '#1F1E1C', paper: '#F1EEE8' };

function matrixOf(payload: string): QrMatrix {
  const r = encodeQr(payload, 'M');
  if (!r.ok) throw new Error(r.error.code);
  return r.value;
}

const m = matrixOf('https://example.com/relief');
const c = cells(m);

describe('matrixToSvg', () => {
  it('is one svg root in the svg namespace with the viewBox of the cells', () => {
    const parts = parseSvg(matrixToSvg(m, COLORS));
    expect(parts.svgCount).toBe(1);
    expect(parts.root.xmlns).toBe('http://www.w3.org/2000/svg');
    expect(parts.root.viewBox).toBe(`0 0 ${c} ${c}`);
  });

  it('is ten pixels per cell in width and height', () => {
    const parts = parseSvg(matrixToSvg(m, COLORS));
    expect(parts.root.width).toBe(String(c * 10));
    expect(parts.root.height).toBe(String(c * 10));
  });

  it('asks for crisp edges', () => {
    expect(parseSvg(matrixToSvg(m, COLORS)).root['shape-rendering']).toBe('crispEdges');
  });

  it('has exactly one rect, in the paper colour, covering all cells', () => {
    const { rects } = parseSvg(matrixToSvg(m, COLORS));
    expect(rects).toHaveLength(1);
    const rect = rects[0] ?? {};
    expect(rect.fill).toBe(COLORS.paper);
    expect(Number(rect.x ?? 0)).toBe(0);
    expect(Number(rect.y ?? 0)).toBe(0);
    expect(Number(rect.width)).toBe(c);
    expect(Number(rect.height)).toBe(c);
  });

  it('has exactly one path, in the ink colour', () => {
    const { paths } = parseSvg(matrixToSvg(m, COLORS));
    expect(paths).toHaveLength(1);
    expect(paths[0]?.fill).toBe(COLORS.ink);
    expect(paths[0]?.d?.length).toBeGreaterThan(0);
  });

  it('uses the colours it is given', () => {
    const { rects, paths } = parseSvg(matrixToSvg(m, { ink: '#102030', paper: '#FFEEDD' }));
    expect(rects[0]?.fill).toBe('#FFEEDD');
    expect(paths[0]?.fill).toBe('#102030');
  });

  it('contains no script, link, url, style, text, font or event attribute', () => {
    expect(forbiddenContent(matrixToSvg(m, COLORS))).toEqual([]);
  });

  it('is the same string every time for the same input', () => {
    expect(matrixToSvg(m, COLORS)).toBe(matrixToSvg(m, { ...COLORS }));
    expect(matrixToSvg(matrixOf(m.payload), COLORS)).toBe(matrixToSvg(m, COLORS));
  });

  it('is a different drawing for a different code', () => {
    expect(matrixToSvg(matrixOf('HELLO'), COLORS)).not.toBe(matrixToSvg(m, COLORS));
  });

  for (const entry of CORPUS) {
    it(`draws exactly the matrix with a light quiet zone: ${entry.name}`, () => {
      const matrix = matrixOf(entry.payload);
      expect(gridMismatches(matrixToSvg(matrix, COLORS), matrix)).toBe(0);
    });
  }

  it('draws nothing in the four-module quiet zone, even for a code with a dark corner module', () => {
    const matrix = matrixOf('HELLO');
    const grid = matrix.size + 8;
    expect(gridMismatches(matrixToSvg(matrix, COLORS), matrix)).toBe(0);
    expect(cells(matrix)).toBe(grid);
  });

  it('draws a hand-made matrix with touching and isolated modules', () => {
    const tiny: QrMatrix = {
      payload: 'tiny',
      version: 1,
      ecc: 'L',
      size: 3,
      // X . X
      // X X .
      // . . X
      modules: Uint8Array.from([1, 0, 1, 1, 1, 0, 0, 0, 1]),
      kinds: new Uint8Array(9),
    };
    expect(gridMismatches(matrixToSvg(tiny, COLORS), tiny)).toBe(0);
  });
});
