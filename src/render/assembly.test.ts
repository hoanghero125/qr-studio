import { describe, expect, it } from 'vitest';
import { encodeQr, type QrMatrix } from '../core/encode';
import { darkCount, isDark } from '../core/matrix';
import { type AssemblyPlan, heightAt, planAssembly } from './assembly';

function matrixOf(payload: string, ecc: 'L' | 'M' | 'Q' | 'H' = 'M'): QrMatrix {
  const r = encodeQr(payload, ecc);
  if (!r.ok) throw new Error(`expected a matrix, got ${r.error.code}`);
  return r.value;
}

// Two payloads of one version (same size), a short and a long one (different sizes), and the
// largest allowed version.
const A = matrixOf('https://example.com/a');
const B = matrixOf('https://example.com/b');
const SMALL = matrixOf('hi');
const LARGE = matrixOf('x'.repeat(200));
const BIGGEST = matrixOf('x'.repeat(640));

const MOTION = { reducedMotion: false, first: false } as const;
const FIRST = { reducedMotion: false, first: true } as const;
const REDUCED = { reducedMotion: true, first: false } as const;

function key(row: number, col: number): number {
  return row * 1000 + col;
}

function darkKeys(m: QrMatrix): Set<number> {
  const out = new Set<number>();
  for (let r = 0; r < m.size; r++)
    for (let c = 0; c < m.size; c++) if (isDark(m, r, c)) out.add(key(r, c));
  return out;
}

function kindOf(m: QrMatrix, row: number, col: number): number {
  return m.kinds[row * m.size + col] ?? -1;
}

/** Distance of a cell centre from the centre of a matrix. */
function distance(m: QrMatrix, row: number, col: number): number {
  const mid = m.size / 2;
  return Math.hypot(row + 0.5 - mid, col + 0.5 - mid);
}

function at(a: ArrayLike<number>, i: number): number {
  const v = a[i];
  if (v === undefined) throw new Error(`no entry ${i}`);
  return v;
}

function near(actual: number, expected: number): void {
  expect(actual).toBeCloseTo(expected, 4);
}

function maxEnd(plan: AssemblyPlan): number {
  let end = 0;
  for (let i = 0; i < plan.count; i++)
    end = Math.max(end, at(plan.delayMs, i) + at(plan.durationMs, i));
  return end;
}

/** Entries of the plan, split into the rising group (next's modules) and the leaving group. */
function groups(
  plan: AssemblyPlan,
  next: QrMatrix | null,
): { rising: number[]; leaving: number[] } {
  const risingCount = next ? darkCount(next) : 0;
  const rising: number[] = [];
  const leaving: number[] = [];
  for (let i = 0; i < plan.count; i++) (i < risingCount ? rising : leaving).push(i);
  return { rising, leaving };
}

describe('planAssembly shape', () => {
  const cases: Array<[string, QrMatrix | null, QrMatrix | null, boolean]> = [
    ['a same-size change', A, B, false],
    ['a size change', SMALL, LARGE, false],
    ['the first assembly', null, A, true],
    ['a clear to nothing', A, null, false],
  ];

  for (const [name, prev, next, first] of cases) {
    describe(name, () => {
      const plan = planAssembly(prev, next, { reducedMotion: false, first });

      it('has one entry per module of next plus one per module that leaves', () => {
        const nextKeys = next ? darkKeys(next) : new Set<number>();
        const prevKeys = prev ? darkKeys(prev) : new Set<number>();
        const sameSize = prev && next && prev.size === next.size;
        const leaving = sameSize
          ? [...prevKeys].filter((k) => !nextKeys.has(k)).length
          : prevKeys.size;
        expect(plan.count).toBe(nextKeys.size + leaving);
      });

      it('has arrays as long as the count', () => {
        for (const a of [
          plan.row,
          plan.col,
          plan.fromHeight,
          plan.toHeight,
          plan.delayMs,
          plan.durationMs,
        ]) {
          expect(a.length).toBe(plan.count);
        }
      });

      it('lists the modules of next first, then the ones that leave', () => {
        const { rising, leaving } = groups(plan, next);
        if (next) {
          expect(new Set(rising.map((i) => key(at(plan.row, i), at(plan.col, i))))).toEqual(
            darkKeys(next),
          );
          expect(rising).toHaveLength(darkCount(next));
        }
        for (const i of leaving) expect(at(plan.toHeight, i)).toBe(0);
        for (const i of rising) expect(at(plan.toHeight, i)).toBe(1);
      });

      it('keeps every height within 0 and 1 and every time non-negative', () => {
        for (let i = 0; i < plan.count; i++) {
          for (const h of [at(plan.fromHeight, i), at(plan.toHeight, i)]) {
            expect(h).toBeGreaterThanOrEqual(0);
            expect(h).toBeLessThanOrEqual(1);
          }
          expect(at(plan.delayMs, i)).toBeGreaterThanOrEqual(0);
          expect(at(plan.durationMs, i)).toBeGreaterThanOrEqual(0);
        }
      });

      it('has a total equal to the largest delay plus duration', () => {
        near(plan.totalMs, maxEnd(plan));
      });

      it('is deterministic', () => {
        const again = planAssembly(prev, next, { reducedMotion: false, first });
        expect(again).toEqual(plan);
      });
    });
  }

  it('has nothing to move for two empty matrices', () => {
    for (const first of [true, false]) {
      const plan = planAssembly(null, null, { reducedMotion: false, first });
      expect(plan.count).toBe(0);
      expect(plan.totalMs).toBe(0);
    }
  });

  it('puts the leaving modules of a same-size change in the previous grid', () => {
    const plan = planAssembly(A, B, MOTION);
    const { leaving } = groups(plan, B);
    const bKeys = darkKeys(B);
    const expected = new Set([...darkKeys(A)].filter((k) => !bKeys.has(k)));
    expect(leaving).toHaveLength(expected.size);
    expect(new Set(leaving.map((i) => key(at(plan.row, i), at(plan.col, i))))).toEqual(expected);
  });

  it('makes every dark module of the previous matrix leave when the size changes', () => {
    const plan = planAssembly(LARGE, SMALL, MOTION);
    const { leaving } = groups(plan, SMALL);
    expect(leaving).toHaveLength(darkCount(LARGE));
    expect(new Set(leaving.map((i) => key(at(plan.row, i), at(plan.col, i))))).toEqual(
      darkKeys(LARGE),
    );
  });

  it('makes every dark module of the previous matrix leave when there is no next matrix', () => {
    const plan = planAssembly(A, null, MOTION);
    expect(plan.count).toBe(darkCount(A));
    for (let i = 0; i < plan.count; i++) expect(at(plan.toHeight, i)).toBe(0);
  });
});

describe('planAssembly for a change of the same size', () => {
  const plan = planAssembly(A, B, MOTION);
  const aKeys = darkKeys(A);
  const bKeys = darkKeys(B);
  const { rising, leaving } = groups(plan, B);
  const unchanged = rising.filter((i) => aKeys.has(key(at(plan.row, i), at(plan.col, i))));
  const added = rising.filter((i) => !aKeys.has(key(at(plan.row, i), at(plan.col, i))));

  it('is a change that adds, keeps and removes modules', () => {
    expect(A.size).toBe(B.size);
    expect(unchanged.length).toBeGreaterThan(0);
    expect(added.length).toBeGreaterThan(0);
    expect(leaving.length).toBeGreaterThan(0);
    expect([...aKeys].some((k) => !bKeys.has(k))).toBe(true);
  });

  it('keeps unchanged modules at full height without moving them', () => {
    for (const i of unchanged) {
      expect(at(plan.fromHeight, i)).toBe(1);
      expect(at(plan.toHeight, i)).toBe(1);
      expect(at(plan.durationMs, i)).toBe(0);
    }
  });

  it('raises new modules from 0 to 1 over 320 ms', () => {
    for (const i of added) {
      expect(at(plan.fromHeight, i)).toBe(0);
      expect(at(plan.toHeight, i)).toBe(1);
      expect(at(plan.durationMs, i)).toBe(320);
    }
  });

  it('sinks removed modules from 1 to 0 over 200 ms', () => {
    for (const i of leaving) {
      expect(at(plan.fromHeight, i)).toBe(1);
      expect(at(plan.toHeight, i)).toBe(0);
      expect(at(plan.durationMs, i)).toBe(200);
    }
  });

  it('delays no module by more than 180 ms', () => {
    for (const i of [...added, ...leaving]) {
      expect(at(plan.delayMs, i)).toBeGreaterThanOrEqual(0);
      expect(at(plan.delayMs, i)).toBeLessThanOrEqual(180);
    }
  });

  function expectDelayNeverShrinksWithDistance(entries: number[], grid: QrMatrix): void {
    const byDistance = entries
      .map((i) => ({
        d: distance(grid, at(plan.row, i), at(plan.col, i)),
        delay: at(plan.delayMs, i),
      }))
      .sort((p, q) => p.d - q.d);
    // Compare through running maxima: delay at distance d >= every delay at a smaller distance.
    let maxBefore = -1;
    let i = 0;
    while (i < byDistance.length) {
      let j = i;
      while (j < byDistance.length && (byDistance[j]?.d ?? 0) - (byDistance[i]?.d ?? 0) < 1e-9) j++;
      const ring = byDistance.slice(i, j);
      for (const e of ring) expect(e.delay).toBeGreaterThanOrEqual(maxBefore - 1e-6);
      for (const e of ring) maxBefore = Math.max(maxBefore, e.delay);
      i = j;
    }
  }

  it('does not shorten the delay of new modules as they get farther from the centre', () => {
    expectDelayNeverShrinksWithDistance(added, B);
  });

  it('does not shorten the delay of removed modules as they get farther from the centre', () => {
    expectDelayNeverShrinksWithDistance(leaving, A);
  });

  it('finishes within 500 ms', () => {
    expect(plan.totalMs).toBeGreaterThan(0);
    expect(plan.totalMs).toBeLessThanOrEqual(500);
  });

  it('has a total of 0 for identical matrices', () => {
    const same = planAssembly(A, A, MOTION);
    expect(same.totalMs).toBe(0);
    expect(same.count).toBe(darkCount(A));
    for (let i = 0; i < same.count; i++) {
      expect(at(same.fromHeight, i)).toBe(1);
      expect(at(same.toHeight, i)).toBe(1);
      expect(at(same.durationMs, i)).toBe(0);
    }
  });
});

describe('planAssembly for a change of size', () => {
  const plan = planAssembly(SMALL, LARGE, MOTION);
  const { rising, leaving } = groups(plan, LARGE);
  const ofKind = (kinds: number[]) =>
    rising.filter((i) => kinds.includes(kindOf(LARGE, at(plan.row, i), at(plan.col, i))));
  const finders = ofKind([1]);
  const patterns = ofKind([2, 3]);
  const data = ofKind([0]);

  it('is a change between two sizes with modules of every kind', () => {
    expect(SMALL.size).not.toBe(LARGE.size);
    expect(finders.length).toBeGreaterThan(0);
    expect(patterns.length).toBeGreaterThan(0);
    expect(data.length).toBeGreaterThan(0);
  });

  it('sinks every previous module at once over 160 ms', () => {
    for (const i of leaving) {
      expect(at(plan.fromHeight, i)).toBe(1);
      expect(at(plan.toHeight, i)).toBe(0);
      expect(at(plan.delayMs, i)).toBe(0);
      expect(at(plan.durationMs, i)).toBe(160);
    }
  });

  it('raises every new module from 0 to 1 over 420 ms', () => {
    for (const i of rising) {
      expect(at(plan.fromHeight, i)).toBe(0);
      expect(at(plan.toHeight, i)).toBe(1);
      expect(at(plan.durationMs, i)).toBe(420);
    }
  });

  it('raises all finder modules together, at 160 ms', () => {
    for (const i of finders) expect(at(plan.delayMs, i)).toBe(160);
  });

  it('raises timing and alignment modules 120 ms after the finders', () => {
    for (const i of patterns) expect(at(plan.delayMs, i)).toBe(280);
  });

  it('starts data modules no earlier than the timing and alignment modules', () => {
    for (const i of data) expect(at(plan.delayMs, i)).toBeGreaterThanOrEqual(280);
  });

  it('orders data modules by distance from the centre, with at most 30 ms of offset', () => {
    const entries = data
      .map((i) => ({
        d: distance(LARGE, at(plan.row, i), at(plan.col, i)),
        delay: at(plan.delayMs, i),
      }))
      .sort((p, q) => q.d - p.d);
    // Walking from the farthest inwards, `minFarther` is the smallest delay among modules that
    // are strictly farther out than the current one.
    let minFarther = Number.POSITIVE_INFINITY;
    let k = 0;
    while (k < entries.length) {
      let j = k;
      while (j < entries.length && (entries[k]?.d ?? 0) - (entries[j]?.d ?? 0) < 1e-9) j++;
      for (const e of entries.slice(k, j))
        expect(e.delay).toBeLessThanOrEqual(minFarther + 30 + 1e-6);
      for (const e of entries.slice(k, j)) minFarther = Math.min(minFarther, e.delay);
      k = j;
    }
  });

  it('spreads data modules over time, not all at once', () => {
    const delays = data.map((i) => at(plan.delayMs, i));
    expect(Math.max(...delays) - Math.min(...delays)).toBeGreaterThan(100);
  });

  it('finishes within 1300 ms', () => {
    expect(plan.totalMs).toBeGreaterThan(0);
    expect(plan.totalMs).toBeLessThanOrEqual(1300);
  });

  it('also holds when the code gets smaller', () => {
    const shrink = planAssembly(LARGE, SMALL, MOTION);
    expect(shrink.totalMs).toBeLessThanOrEqual(1300);
    const { rising: up, leaving: down } = groups(shrink, SMALL);
    for (const i of down) expect(at(shrink.durationMs, i)).toBe(160);
    for (const i of up) expect(at(shrink.durationMs, i)).toBe(420);
  });
});

describe('planAssembly for the first assembly', () => {
  const plan = planAssembly(null, LARGE, FIRST);
  const { rising } = groups(plan, LARGE);
  const ofKind = (kinds: number[]) =>
    rising.filter((i) => kinds.includes(kindOf(LARGE, at(plan.row, i), at(plan.col, i))));

  it('has no sinking entries', () => {
    expect(plan.count).toBe(darkCount(LARGE));
  });

  it('raises every module from 0 to 1 over 420 ms', () => {
    for (const i of rising) {
      expect(at(plan.fromHeight, i)).toBe(0);
      expect(at(plan.toHeight, i)).toBe(1);
      expect(at(plan.durationMs, i)).toBe(420);
    }
  });

  it('raises the finders at once', () => {
    for (const i of ofKind([1])) expect(at(plan.delayMs, i)).toBe(0);
  });

  it('raises timing and alignment modules at 120 ms', () => {
    const patterns = ofKind([2, 3]);
    expect(patterns.length).toBeGreaterThan(0);
    for (const i of patterns) expect(at(plan.delayMs, i)).toBe(120);
  });

  it('starts data modules no earlier than the timing and alignment modules', () => {
    for (const i of ofKind([0])) expect(at(plan.delayMs, i)).toBeGreaterThanOrEqual(120);
  });

  it('finishes within 1140 ms', () => {
    expect(plan.totalMs).toBeGreaterThan(0);
    expect(plan.totalMs).toBeLessThanOrEqual(1140);
  });
});

describe('planAssembly timing figures of the design that need both ends', () => {
  it('lets a same-size change ripple out to nearly 180 ms, not only stay under it', () => {
    const plan = planAssembly(A, B, MOTION);
    const { rising } = groups(plan, B);
    const aKeys = darkKeys(A);
    const added = rising.filter((i) => !aKeys.has(key(at(plan.row, i), at(plan.col, i))));
    const latest = Math.max(...added.map((i) => at(plan.delayMs, i)));
    expect(latest).toBeGreaterThanOrEqual(120);
    expect(latest).toBeLessThanOrEqual(180);
  });

  it('spreads the data modules of a size change across 520 ms plus at most 30 ms of offset', () => {
    const plan = planAssembly(SMALL, LARGE, MOTION);
    const { rising } = groups(plan, LARGE);
    const data = rising.filter((i) => kindOf(LARGE, at(plan.row, i), at(plan.col, i)) === 0);
    const delays = data.map((i) => at(plan.delayMs, i));
    // The data group starts after the sink (160) and the pattern step (120).
    expect(Math.min(...delays)).toBeGreaterThanOrEqual(280);
    expect(Math.max(...delays)).toBeLessThanOrEqual(280 + 520 + 30);
    expect(Math.max(...delays) - Math.min(...delays)).toBeGreaterThanOrEqual(400);
  });

  it('spreads the data modules of the first assembly across 520 ms plus at most 30 ms', () => {
    const plan = planAssembly(null, LARGE, FIRST);
    const { rising } = groups(plan, LARGE);
    const data = rising.filter((i) => kindOf(LARGE, at(plan.row, i), at(plan.col, i)) === 0);
    const delays = data.map((i) => at(plan.delayMs, i));
    expect(Math.min(...delays)).toBeGreaterThanOrEqual(120);
    expect(Math.max(...delays)).toBeLessThanOrEqual(120 + 520 + 30);
    expect(Math.max(...delays) - Math.min(...delays)).toBeGreaterThanOrEqual(400);
  });

  it('uses most of the time the design allows for a size change and for a first assembly', () => {
    expect(planAssembly(SMALL, LARGE, MOTION).totalMs).toBeGreaterThanOrEqual(1000);
    expect(planAssembly(null, LARGE, FIRST).totalMs).toBeGreaterThanOrEqual(800);
  });

  it('gives a rise a real overshoot, of at least 1 percent of its travel', () => {
    const plan = planAssembly(A, B, MOTION);
    const { rising } = groups(plan, B);
    const aKeys = darkKeys(A);
    const added = rising.filter((i) => !aKeys.has(key(at(plan.row, i), at(plan.col, i))));
    const i = added[0];
    if (i === undefined) throw new Error('no module rises');
    const delay = at(plan.delayMs, i);
    let peak = 0;
    for (let t = delay; t <= delay + 320; t += 1) peak = Math.max(peak, heightAt(plan, i, t));
    expect(peak).toBeGreaterThanOrEqual(1.01);
    expect(peak).toBeLessThanOrEqual(1.03 + 1e-6);
  });

  it('has no sink in a first assembly even when the code is large', () => {
    const plan = planAssembly(null, BIGGEST, FIRST);
    expect(plan.count).toBe(darkCount(BIGGEST));
    for (let i = 0; i < plan.count; i++) expect(at(plan.toHeight, i)).toBe(1);
  });
});

describe('planAssembly with reduced motion', () => {
  const cases: Array<[string, QrMatrix | null, QrMatrix | null, boolean]> = [
    ['a same-size change', A, B, false],
    ['a size change', SMALL, LARGE, false],
    ['the first assembly', null, A, true],
    ['a clear to nothing', A, null, false],
    ['identical matrices', A, A, false],
  ];
  for (const [name, prev, next, first] of cases) {
    it(`has no delay, duration or total for ${name}`, () => {
      const plan = planAssembly(prev, next, { reducedMotion: true, first });
      expect(plan.totalMs).toBe(0);
      for (let i = 0; i < plan.count; i++) {
        expect(at(plan.delayMs, i)).toBe(0);
        expect(at(plan.durationMs, i)).toBe(0);
      }
    });
  }

  it('still has the same entries as the animated plan', () => {
    const animated = planAssembly(A, B, MOTION);
    const reduced = planAssembly(A, B, REDUCED);
    expect(reduced.count).toBe(animated.count);
    expect(reduced.toHeight).toEqual(animated.toHeight);
  });
});

describe('planAssembly interrupted from current heights', () => {
  const heightFor = (row: number, col: number) => ((row * 31 + col * 17) % 10) / 10;

  it('starts every entry from the current height of its cell', () => {
    const plan = planAssembly(A, B, { ...MOTION, currentHeight: heightFor });
    for (let i = 0; i < plan.count; i++) {
      near(at(plan.fromHeight, i), heightFor(at(plan.row, i), at(plan.col, i)));
    }
  });

  it('uses the current heights for a size change too', () => {
    const plan = planAssembly(SMALL, LARGE, { ...MOTION, currentHeight: heightFor });
    for (let i = 0; i < plan.count; i++) {
      near(at(plan.fromHeight, i), heightFor(at(plan.row, i), at(plan.col, i)));
    }
  });

  it('does not move an entry that is already at its target height', () => {
    const plan = planAssembly(A, B, { ...MOTION, currentHeight: () => 1 });
    const { rising, leaving } = groups(plan, B);
    for (const i of rising) expect(at(plan.durationMs, i)).toBe(0);
    for (const i of leaving) expect(at(plan.durationMs, i)).toBeGreaterThan(0);
  });

  it('moves an entry that is part way to its target', () => {
    const plan = planAssembly(A, B, { ...MOTION, currentHeight: () => 0.5 });
    for (let i = 0; i < plan.count; i++) expect(at(plan.durationMs, i)).toBeGreaterThan(0);
  });

  it('gives a zero duration to every entry whose start equals its target', () => {
    const plan = planAssembly(A, B, { ...MOTION, currentHeight: heightFor });
    for (let i = 0; i < plan.count; i++) {
      if (at(plan.fromHeight, i) === at(plan.toHeight, i)) expect(at(plan.durationMs, i)).toBe(0);
    }
  });

  it('is unchanged when no current height is given', () => {
    expect(planAssembly(A, B, { ...MOTION, currentHeight: undefined })).toEqual(
      planAssembly(A, B, MOTION),
    );
  });
});

describe('heightAt', () => {
  const sameSize = planAssembly(A, B, MOTION);
  const resized = planAssembly(SMALL, LARGE, MOTION);

  function entriesWhere(plan: AssemblyPlan, rise: boolean, limit = 25): number[] {
    const out: number[] = [];
    for (let i = 0; i < plan.count && out.length < limit; i++) {
      const moves = at(plan.durationMs, i) > 0;
      const rises = at(plan.toHeight, i) > at(plan.fromHeight, i);
      if (moves && rises === rise) out.push(i);
    }
    return out;
  }

  for (const [name, plan] of [
    ['a same-size change', sameSize],
    ['a size change', resized],
  ] as const) {
    describe(name, () => {
      const rises = entriesWhere(plan, true);
      const sinks = entriesWhere(plan, false);

      it('has entries that rise and sink', () => {
        expect(rises.length).toBeGreaterThan(0);
        expect(sinks.length).toBeGreaterThan(0);
      });

      it('holds the start height up to the delay', () => {
        for (const i of [...rises, ...sinks]) {
          const delay = at(plan.delayMs, i);
          near(heightAt(plan, i, -50), at(plan.fromHeight, i));
          near(heightAt(plan, i, 0), at(plan.fromHeight, i));
          if (delay > 0) near(heightAt(plan, i, delay - 0.5), at(plan.fromHeight, i));
        }
      });

      it('holds the target height from delay plus duration on', () => {
        for (const i of [...rises, ...sinks]) {
          const end = at(plan.delayMs, i) + at(plan.durationMs, i);
          near(heightAt(plan, i, end), at(plan.toHeight, i));
          near(heightAt(plan, i, end + 1000), at(plan.toHeight, i));
        }
      });

      it('is continuous between delay and end', () => {
        for (const i of [...rises, ...sinks]) {
          const from = at(plan.fromHeight, i);
          const to = at(plan.toHeight, i);
          const travel = Math.abs(to - from);
          const delay = at(plan.delayMs, i);
          const end = delay + at(plan.durationMs, i);
          let last = heightAt(plan, i, delay);
          for (let t = delay + 1; t <= end + 1; t++) {
            const h = heightAt(plan, i, t);
            expect(Math.abs(h - last)).toBeLessThanOrEqual(0.04 * travel);
            last = h;
          }
        }
      });

      it('overshoots a rise by at most 3 percent of the travel', () => {
        for (const i of rises) {
          const from = at(plan.fromHeight, i);
          const to = at(plan.toHeight, i);
          const delay = at(plan.delayMs, i);
          const end = delay + at(plan.durationMs, i);
          for (let t = delay; t <= end; t += 2) {
            expect(heightAt(plan, i, t)).toBeLessThanOrEqual(to + 0.03 * (to - from) + 1e-6);
            expect(heightAt(plan, i, t)).toBeGreaterThanOrEqual(from - 1e-6);
          }
        }
      });

      it('eases a rise out: it is past the halfway mark at half the duration', () => {
        for (const i of rises) {
          const from = at(plan.fromHeight, i);
          const to = at(plan.toHeight, i);
          const mid = at(plan.delayMs, i) + at(plan.durationMs, i) / 2;
          expect(heightAt(plan, i, mid)).toBeGreaterThan(from + 0.5 * (to - from));
        }
      });

      it('never lifts a sink above its start and eases it in', () => {
        for (const i of sinks) {
          const from = at(plan.fromHeight, i);
          const to = at(plan.toHeight, i);
          const delay = at(plan.delayMs, i);
          const duration = at(plan.durationMs, i);
          for (let t = delay; t <= delay + duration; t += 2) {
            expect(heightAt(plan, i, t)).toBeLessThanOrEqual(from + 1e-6);
            expect(heightAt(plan, i, t)).toBeGreaterThanOrEqual(to - 1e-6);
          }
          expect(heightAt(plan, i, delay + duration / 2)).toBeGreaterThan(to + 0.5 * (from - to));
        }
      });
    });
  }

  it('gives the target for an entry with no duration', () => {
    const still = sameSize.durationMs.indexOf(0);
    expect(still).toBeGreaterThanOrEqual(0);
    near(heightAt(sameSize, still, at(sameSize.delayMs, still)), at(sameSize.toHeight, still));
    near(heightAt(sameSize, still, 10_000), at(sameSize.toHeight, still));
  });

  it('shows every module at its target when reduced motion is on', () => {
    const plan = planAssembly(A, B, REDUCED);
    for (let i = 0; i < plan.count; i++) {
      near(heightAt(plan, i, 0), at(plan.toHeight, i));
    }
  });
});

describe('planAssembly cost', () => {
  it('plans the largest code in well under one frame budget of work', () => {
    expect(BIGGEST.version).toBe(20);
    const other = matrixOf(`y${'x'.repeat(639)}`);
    expect(other.version).toBe(20);
    planAssembly(BIGGEST, other, MOTION); // warm up
    const start = performance.now();
    planAssembly(BIGGEST, other, MOTION);
    planAssembly(SMALL, BIGGEST, { ...MOTION, currentHeight: () => 0.5 });
    const elapsed = performance.now() - start;
    expect(elapsed).toBeLessThan(50);
  });
});

describe('module boundaries', () => {
  type Dirent = { name: string; isDirectory(): boolean };
  type Fs = {
    readdir(dir: URL, opts: { withFileTypes: true }): Promise<Dirent[]>;
    readFile(file: URL, encoding: 'utf8'): Promise<string>;
  };
  const FS_MODULE = 'node:fs/promises';

  async function sources(dir: URL, fs: Fs): Promise<URL[]> {
    const out: URL[] = [];
    for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
      const url = new URL(entry.isDirectory() ? `${entry.name}/` : entry.name, dir);
      if (entry.isDirectory()) out.push(...(await sources(url, fs)));
      else if (/\.ts$/.test(entry.name)) out.push(url);
    }
    return out;
  }

  it('imports three only inside the relief folder', async () => {
    const fs = (await import(FS_MODULE)) as Fs;
    const root = new URL('../', import.meta.url);
    const offenders: string[] = [];
    for (const file of await sources(root, fs)) {
      if (file.pathname.includes('/src/render/relief/')) continue;
      if (/\.test\.ts$/.test(file.pathname)) continue;
      const text = await fs.readFile(file, 'utf8');
      if (/(?:from|import\()\s*['"]three(?:['"/])/.test(text)) offenders.push(file.pathname);
    }
    expect(offenders).toEqual([]);
  });
});
