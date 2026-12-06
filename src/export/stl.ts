import { type QrMatrix, QUIET_ZONE } from '../core/encode';
import { cells, isDark } from '../core/matrix';

export interface StlOptions {
  moduleMm?: number;
  baseMm?: number;
  reliefMm?: number;
}

export interface StlInfo {
  moduleMm: number;
  edgeMm: number;
  heightMm: number;
  triangles: number;
}

const round2 = (x: number) => Math.round(x * 100) / 100;
const HEADER = 'Relief QR, units mm';

function resolve(m: QrMatrix, opts: StlOptions) {
  return {
    moduleMm: opts.moduleMm ?? round2(Math.max(1.6, 80 / cells(m))),
    baseMm: opts.baseMm ?? 2.0,
    reliefMm: opts.reliefMm ?? 1.2,
  };
}

/** Whether cell (row, col) of the matrix with its quiet zone is raised. */
function raised(m: QrMatrix, row: number, col: number): boolean {
  return isDark(m, row - QUIET_ZONE, col - QUIET_ZONE);
}

/** Edge-adjacent cell pairs of different height. */
function stepCount(m: QrMatrix): number {
  const c = cells(m);
  let d = 0;
  for (let row = 0; row < c; row++) {
    for (let col = 0; col < c; col++) {
      if (col + 1 < c && raised(m, row, col) !== raised(m, row, col + 1)) d++;
      if (row + 1 < c && raised(m, row, col) !== raised(m, row + 1, col)) d++;
    }
  }
  return d;
}

export function stlDimensions(m: QrMatrix, opts: StlOptions = {}): StlInfo {
  const { moduleMm, baseMm, reliefMm } = resolve(m, opts);
  const c = cells(m);
  return {
    moduleMm,
    edgeMm: c * moduleMm,
    heightMm: baseMm + reliefMm,
    triangles: 4 * c * c + 8 * c + 2 * stepCount(m),
  };
}

type Vec = readonly [number, number, number];

/** A binary STL of the height field in design 10: row 0 at +Y, column 0 at x = 0, millimetres. */
export function matrixToStl(m: QrMatrix, opts: StlOptions = {}): Uint8Array<ArrayBuffer> {
  const { moduleMm, baseMm, reliefMm } = resolve(m, opts);
  const c = cells(m);
  const count = stlDimensions(m, opts).triangles;
  const bytes = new Uint8Array(84 + 50 * count);
  const view = new DataView(bytes.buffer);
  for (let i = 0; i < HEADER.length; i++) bytes[i] = HEADER.charCodeAt(i);
  view.setUint32(80, count, true);

  let at = 84;
  const tri = (n: Vec, a: Vec, b: Vec, d: Vec) => {
    const floats = [...n, ...a, ...b, ...d];
    for (let i = 0; i < 12; i++) view.setFloat32(at + 4 * i, floats[i] ?? 0, true);
    at += 50;
  };
  /** A quad given counter-clockwise as seen from outside, as two triangles. */
  const quad = (n: Vec, a: Vec, b: Vec, d: Vec, e: Vec) => {
    tri(n, a, b, d);
    tri(n, a, d, e);
  };

  // Lattice coordinates come from integer indices, so shared vertices are bit-identical.
  const x = (col: number) => col * moduleMm;
  const y = (row: number) => (c - row) * moduleMm; // lattice line above matrix row `row`
  const height = (row: number, col: number) => (raised(m, row, col) ? baseMm + reliefMm : baseMm);

  const UP: Vec = [0, 0, 1];
  const DOWN: Vec = [0, 0, -1];
  const PX: Vec = [1, 0, 0];
  const MX: Vec = [-1, 0, 0];
  const PY: Vec = [0, 1, 0];
  const MY: Vec = [0, -1, 0];

  for (let row = 0; row < c; row++) {
    for (let col = 0; col < c; col++) {
      const x0 = x(col);
      const x1 = x(col + 1);
      const y0 = y(row + 1);
      const y1 = y(row);
      const z = height(row, col);
      quad(UP, [x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]);
      quad(DOWN, [x0, y0, 0], [x0, y1, 0], [x1, y1, 0], [x1, y0, 0]);

      // wall towards the right neighbour, in the plane x = x1
      if (col + 1 < c && raised(m, row, col) !== raised(m, row, col + 1)) {
        const lo = Math.min(z, height(row, col + 1));
        const hi = Math.max(z, height(row, col + 1));
        if (z > lo) quad(PX, [x1, y0, lo], [x1, y1, lo], [x1, y1, hi], [x1, y0, hi]);
        else quad(MX, [x1, y0, lo], [x1, y0, hi], [x1, y1, hi], [x1, y1, lo]);
      }
      // wall towards the lower neighbour, in the plane y = y0
      if (row + 1 < c && raised(m, row, col) !== raised(m, row + 1, col)) {
        const lo = Math.min(z, height(row + 1, col));
        const hi = Math.max(z, height(row + 1, col));
        if (z > lo) quad(MY, [x0, y0, lo], [x1, y0, lo], [x1, y0, hi], [x0, y0, hi]);
        else quad(PY, [x0, y0, lo], [x0, y0, hi], [x1, y0, hi], [x1, y0, lo]);
      }
      // outer walls
      if (col === 0) quad(MX, [x0, y0, 0], [x0, y0, z], [x0, y1, z], [x0, y1, 0]);
      if (col === c - 1) quad(PX, [x1, y0, 0], [x1, y1, 0], [x1, y1, z], [x1, y0, z]);
      if (row === 0) quad(PY, [x0, y1, 0], [x0, y1, z], [x1, y1, z], [x1, y1, 0]);
      if (row === c - 1) quad(MY, [x0, y0, 0], [x1, y0, 0], [x1, y0, z], [x0, y0, z]);
    }
  }
  return bytes;
}
