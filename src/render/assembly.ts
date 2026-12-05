import type { QrMatrix } from '../core/encode';
import { isDark } from '../core/matrix';

// All durations of the assembly animation live here (docs/design.md section 9.4).
const RISE_MS = 320;
const SINK_MS = 200;
const RIPPLE_MS = 180;
const RESIZE_SINK_MS = 160;
const RESIZE_RISE_MS = 420;
const PATTERN_STEP_MS = 120;
const DATA_SPREAD_MS = 520;
const DATA_JITTER_MS = 30;
const OVERSHOOT = 0.85; // back-ease strength; overshoots a rise by about 2.7% of its travel

export interface AssemblyPlan {
  /** One entry per dark module of `next` followed by one per module that leaves. */
  readonly count: number;
  readonly row: Uint16Array;
  readonly col: Uint16Array;
  readonly fromHeight: Float32Array; // 0..1 of full height
  readonly toHeight: Float32Array; // 0 for modules that leave
  readonly delayMs: Float32Array;
  readonly durationMs: Float32Array;
  readonly totalMs: number; // 0 when nothing animates
}

export interface AssemblyOptions {
  reducedMotion: boolean;
  first: boolean;
  /** Height (0..1) a module has right now, in the grid its entry refers to. Used to continue
   *  an interrupted animation instead of assuming 0 or 1. */
  currentHeight?: (row: number, col: number) => number;
}

/** A pseudo-random whole number from a position, the same on every call. */
function hash(row: number, col: number): number {
  return (Math.imul(row + 1, 73856093) ^ Math.imul(col + 1, 19349663)) >>> 0;
}

function darkModules(m: QrMatrix | null): { row: number; col: number }[] {
  const out: { row: number; col: number }[] = [];
  if (!m) return out;
  for (let row = 0; row < m.size; row++)
    for (let col = 0; col < m.size; col++) if (isDark(m, row, col)) out.push({ row, col });
  return out;
}

export function planAssembly(
  prev: QrMatrix | null,
  next: QrMatrix | null,
  opts: AssemblyOptions,
): AssemblyPlan {
  const sameSize = prev !== null && next !== null && prev.size === next.size;
  const rising = darkModules(next);
  const leaving = darkModules(prev).filter(
    (p) => !sameSize || !next || !isDark(next, p.row, p.col),
  );
  const count = rising.length + leaving.length;
  const row = new Uint16Array(count);
  const col = new Uint16Array(count);
  const fromHeight = new Float32Array(count);
  const toHeight = new Float32Array(count);
  const delayMs = new Float32Array(count);
  const durationMs = new Float32Array(count);

  /** 0 at the centre of a grid, 1 at its corner. */
  const reach = (size: number, r: number, c: number) =>
    Math.hypot(r + 0.5 - size / 2, c + 0.5 - size / 2) / ((size / 2) * Math.SQRT2);

  // Where each group starts when the code changes size.
  const sinkLead = opts.first || !prev ? 0 : RESIZE_SINK_MS;

  for (let i = 0; i < count; i++) {
    const isRising = i < rising.length;
    const m = isRising ? rising[i] : leaving[i - rising.length];
    if (!m) continue;
    row[i] = m.row;
    col[i] = m.col;
    toHeight[i] = isRising ? 1 : 0;
    const assumed = isRising ? (sameSize && prev && isDark(prev, m.row, m.col) ? 1 : 0) : 1;
    const from = opts.currentHeight ? opts.currentHeight(m.row, m.col) : assumed;
    fromHeight[i] = Math.min(1, Math.max(0, from));
    const to = toHeight[i] ?? 0;
    const travels = fromHeight[i] !== to;
    if (opts.reducedMotion || !travels) continue;

    if (sameSize) {
      const grid = (isRising ? next : prev)?.size ?? 0;
      delayMs[i] = RIPPLE_MS * reach(grid, m.row, m.col);
      durationMs[i] = isRising ? RISE_MS : SINK_MS;
    } else if (!isRising) {
      durationMs[i] = RESIZE_SINK_MS;
    } else {
      const kind = next?.kinds[m.row * next.size + m.col] ?? 0;
      let delay = sinkLead;
      if (kind !== 1) delay += PATTERN_STEP_MS;
      if (kind === 0) {
        delay +=
          DATA_SPREAD_MS * reach(next?.size ?? 1, m.row, m.col) +
          (hash(m.row, m.col) % (DATA_JITTER_MS + 1));
      }
      delayMs[i] = delay;
      durationMs[i] = RESIZE_RISE_MS;
    }
  }

  let totalMs = 0;
  for (let i = 0; i < count; i++)
    totalMs = Math.max(totalMs, (delayMs[i] ?? 0) + (durationMs[i] ?? 0));
  return { count, row, col, fromHeight, toHeight, delayMs, durationMs, totalMs };
}

/** Height of entry `i` at `tMs` after the plan started: eased, continuous, settled at the end. */
export function heightAt(plan: AssemblyPlan, i: number, tMs: number): number {
  const from = plan.fromHeight[i] ?? 0;
  const to = plan.toHeight[i] ?? 0;
  const delay = plan.delayMs[i] ?? 0;
  const duration = plan.durationMs[i] ?? 0;
  if (tMs >= delay + duration) return to;
  if (tMs <= delay) return from;
  const p = (tMs - delay) / duration;
  if (to > from) {
    const x = p - 1; // ease out with a small overshoot
    return from + (to - from) * (1 + (OVERSHOOT + 1) * x * x * x + OVERSHOOT * x * x);
  }
  return from + (to - from) * p * p; // ease in
}
