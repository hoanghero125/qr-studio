// Reading and checking a binary STL, independent of the exporter that wrote it.
// Shared by the unit test of the exporter and by the browser test of the downloaded file.

export const QUIET = 4; // modules of quiet zone on every side

export type Vec = [number, number, number];

export interface Triangle {
  normal: Vec;
  vertices: [Vec, Vec, Vec];
  attribute: number;
}

export interface StlFile {
  header: Uint8Array;
  declaredCount: number;
  byteLength: number;
  triangles: Triangle[];
}

/** The part of a matrix these checks need; a `QrMatrix` fits. */
export interface MatrixLike {
  size: number;
  modules: ArrayLike<number>;
}

export function parseStl(bytes: Uint8Array): StlFile {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const declaredCount = view.getUint32(80, true);
  const triangles: Triangle[] = [];
  const available = Math.floor((bytes.byteLength - 84) / 50);
  for (let t = 0; t < Math.min(declaredCount, available); t++) {
    const at = 84 + t * 50;
    const f = (k: number) => view.getFloat32(at + 4 * k, true);
    triangles.push({
      normal: [f(0), f(1), f(2)],
      vertices: [
        [f(3), f(4), f(5)],
        [f(6), f(7), f(8)],
        [f(9), f(10), f(11)],
      ],
      attribute: view.getUint16(at + 48, true),
    });
  }
  return {
    header: bytes.subarray(0, 80),
    declaredCount,
    byteLength: bytes.byteLength,
    triangles,
  };
}

export function headerText(stl: StlFile): string {
  let text = '';
  for (const b of stl.header) text += String.fromCharCode(b);
  return text;
}

export function headerIsAscii(stl: StlFile): boolean {
  return stl.header.every((b) => b < 128);
}

const key = (v: Vec) => `${v[0]},${v[1]},${v[2]}`;

/** Directed edges a->b whose reverse b->a does not occur the same number of times. */
export function unmatchedEdges(stl: StlFile): number {
  const count = new Map<string, number>();
  for (const {
    vertices: [a, b, c],
  } of stl.triangles) {
    for (const [p, q] of [
      [a, b],
      [b, c],
      [c, a],
    ] as const) {
      const k = `${key(p)}>${key(q)}`;
      count.set(k, (count.get(k) ?? 0) + 1);
    }
  }
  let bad = 0;
  for (const [k, n] of count) {
    const [p, q] = k.split('>') as [string, string];
    if ((count.get(`${q}>${p}`) ?? 0) !== n) bad++;
  }
  return bad;
}

function cross(u: Vec, v: Vec): Vec {
  return [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
}
const sub = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

export function degenerateTriangles(stl: StlFile): number {
  let bad = 0;
  for (const {
    vertices: [a, b, c],
  } of stl.triangles) {
    const n = cross(sub(b, a), sub(c, a));
    if (Math.hypot(n[0], n[1], n[2]) < 1e-6) bad++;
  }
  return bad;
}

/** Triangles whose stored normal is not a unit vector or points against the counter-clockwise winding. */
export function badNormals(stl: StlFile): number {
  let bad = 0;
  for (const {
    normal,
    vertices: [a, b, c],
  } of stl.triangles) {
    const g = cross(sub(b, a), sub(c, a));
    const len = Math.hypot(g[0], g[1], g[2]);
    const unit = Math.abs(Math.hypot(normal[0], normal[1], normal[2]) - 1) < 1e-4;
    const agrees = len > 0 && dot(normal, g) / len > 0.9999;
    if (!unit || !agrees) bad++;
  }
  return bad;
}

export function signedVolume(stl: StlFile): number {
  let sum = 0;
  for (const {
    vertices: [a, b, c],
  } of stl.triangles)
    sum += dot(a, cross(b, c)) / 6;
  return sum;
}

export function boundingBox(stl: StlFile): { min: Vec; max: Vec } {
  const min: Vec = [Infinity, Infinity, Infinity];
  const max: Vec = [-Infinity, -Infinity, -Infinity];
  for (const t of stl.triangles) {
    for (const v of t.vertices) {
      for (let k = 0; k < 3; k++) {
        min[k] = Math.min(min[k] as number, v[k] as number);
        max[k] = Math.max(max[k] as number, v[k] as number);
      }
    }
  }
  return { min, max };
}

/** 1 for a raised cell, 0 for a light one; cell (row, col) of matrix plus quiet zone, row 0 at the top. */
export function heightGrid(m: MatrixLike): number[][] {
  const c = m.size + 2 * QUIET;
  const grid: number[][] = [];
  for (let row = 0; row < c; row++) {
    const line: number[] = [];
    for (let col = 0; col < c; col++) {
      const r = row - QUIET;
      const k = col - QUIET;
      const inside = r >= 0 && k >= 0 && r < m.size && k < m.size;
      line.push(inside && m.modules[r * m.size + k] === 1 ? 1 : 0);
    }
    grid.push(line);
  }
  return grid;
}

/** Edge-adjacent cell pairs of different height, counted from the matrix alone. */
export function heightSteps(m: MatrixLike): number {
  const g = heightGrid(m);
  let d = 0;
  for (let row = 0; row < g.length; row++) {
    for (let col = 0; col < g.length; col++) {
      if (col + 1 < g.length && g[row]?.[col] !== g[row]?.[col + 1]) d++;
      if (row + 1 < g.length && g[row]?.[col] !== g[row + 1]?.[col]) d++;
    }
  }
  return d;
}

/** n = 4 C^2 + 8 C + 2 D */
export function expectedTriangleCount(m: MatrixLike): number {
  const c = m.size + 2 * QUIET;
  return 4 * c * c + 8 * c + 2 * heightSteps(m);
}

export function expectedVolume(
  m: MatrixLike,
  moduleMm: number,
  baseMm: number,
  reliefMm: number,
): number {
  const c = m.size + 2 * QUIET;
  let dark = 0;
  for (let i = 0; i < m.size * m.size; i++) dark += m.modules[i] === 1 ? 1 : 0;
  return (c * moduleMm) ** 2 * baseMm + dark * moduleMm ** 2 * reliefMm;
}

/**
 * The height of the top surface over every cell, read from the upward-facing triangles:
 * result[row][col] is for matrix row `row - 4` and column `col - 4`, so the grid has the
 * orientation of the matrix (row 0 at the +Y edge, column 0 at x = 0). Cells with no upward
 * triangle are NaN.
 */
export function topHeights(stl: StlFile, cellsPerSide: number, moduleMm: number): number[][] {
  const out: number[][] = Array.from({ length: cellsPerSide }, () =>
    new Array<number>(cellsPerSide).fill(Number.NaN),
  );
  for (const {
    vertices: [a, b, c],
    normal,
  } of stl.triangles) {
    if (normal[2] < 0.99) continue;
    const x = (a[0] + b[0] + c[0]) / 3;
    const y = (a[1] + b[1] + c[1]) / 3;
    const col = Math.floor(x / moduleMm);
    const row = cellsPerSide - 1 - Math.floor(y / moduleMm);
    const line = out[row];
    if (line && col >= 0 && col < cellsPerSide) line[col] = (a[2] + b[2] + c[2]) / 3;
  }
  return out;
}
