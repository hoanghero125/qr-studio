import { describe, expect, it } from 'vitest';
import { doneState, errorState, matrixOf, stateOf } from '../../test/helpers/state';
import { encodeQr } from '../core/encode';
import { stlDimensions } from '../export/stl';
import { downloadGates, stlInfoText } from './downloads';

const ALL = { png: true, svg: true, stl: true };
const NONE = { png: false, svg: false, stl: false };

describe('downloadGates', () => {
  for (const mode of ['relief', 'flat'] as const) {
    it(`turns everything on for a pass in ${mode} mode`, () => {
      expect(downloadGates(doneState('pass', { mode }))).toEqual(ALL);
    });

    it(`turns everything on for a marginal result in ${mode} mode`, () => {
      expect(downloadGates(doneState('marginal', { mode }))).toEqual(ALL);
    });
  }

  it('keeps SVG and STL but not PNG after a failure in relief mode', () => {
    expect(downloadGates(doneState('fail', { mode: 'relief' }))).toEqual({
      png: false,
      svg: true,
      stl: true,
    });
  });

  it('turns everything off after a failure in flat mode', () => {
    expect(downloadGates(doneState('fail', { mode: 'flat' }))).toEqual(NONE);
  });

  it('turns everything off while checking', () => {
    for (const mode of ['relief', 'flat'] as const) {
      const state = stateOf({ mode, scan: { status: 'checking', generation: 3 } });
      expect(downloadGates(state), mode).toEqual(NONE);
    }
  });

  it('turns everything off before the first check', () => {
    for (const mode of ['relief', 'flat'] as const) {
      expect(downloadGates(stateOf({ mode, scan: { status: 'idle' } })), mode).toEqual(NONE);
    }
  });

  it('turns everything off when the content is in error, even with an old passing result', () => {
    expect(downloadGates(errorState())).toEqual(NONE);
    const old = doneState('pass');
    expect(downloadGates({ ...old, encoded: errorState().encoded })).toEqual(NONE);
  });

  it('counts a result for an older generation as checking, for every verdict and mode', () => {
    for (const verdict of ['pass', 'marginal', 'fail'] as const) {
      for (const mode of ['relief', 'flat'] as const) {
        const state = doneState(verdict, { mode, renderGeneration: 4 }, 3);
        expect(downloadGates(state), `${verdict} ${mode}`).toEqual(NONE);
      }
    }
  });
});

describe('stlInfoText', () => {
  const TIMES = '×';

  it('shows 168 x 168 x 3.2 mm for the largest code', () => {
    const r = encodeQr('1'.repeat(2061), 'L');
    if (!r.ok) throw new Error(r.error.code);
    expect(stlInfoText(r.value)).toBe(`168 ${TIMES} 168 ${TIMES} 3.2 mm`);
  });

  it('formats the edge from stlDimensions with at most one decimal and drops a trailing .0', () => {
    const m = matrixOf('https://example.com/relief');
    const edge = Math.round(stlDimensions(m).edgeMm * 10) / 10;
    expect(stlInfoText(m)).toBe(`${edge} ${TIMES} ${edge} ${TIMES} 3.2 mm`);
  });

  it('writes a whole-millimetre edge without a decimal point', () => {
    // a 29-cell code is 29 * 2.76 = 80.04 mm across, which rounds to 80.0
    const m = matrixOf('HELLO');
    expect(stlInfoText(m)).toBe(`80 ${TIMES} 80 ${TIMES} 3.2 mm`);
  });

  it('uses the multiplication sign, not the letter x', () => {
    expect(stlInfoText(matrixOf('HELLO'))).toContain('×');
    expect(stlInfoText(matrixOf('HELLO'))).not.toMatch(/\dx\d| x /);
  });
});
