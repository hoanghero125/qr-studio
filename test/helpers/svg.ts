// Reading an exported QR SVG without a browser: structure, forbidden content, and the grid it draws.
import { type MatrixLike, QUIET } from './stl';

export interface SvgParts {
  svgCount: number;
  root: Record<string, string>;
  rects: Record<string, string>[];
  paths: Record<string, string>[];
}

function attributes(tag: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [, name, value] of tag.matchAll(/([\w:-]+)\s*=\s*"([^"]*)"/g)) {
    out[name as string] = value as string;
  }
  return out;
}

export function parseSvg(svg: string): SvgParts {
  const roots = svg.match(/<svg\b[^>]*>/g) ?? [];
  return {
    svgCount: roots.length,
    root: attributes(roots[0] ?? ''),
    rects: (svg.match(/<rect\b[^>]*>/g) ?? []).map(attributes),
    paths: (svg.match(/<path\b[^>]*>/g) ?? []).map(attributes),
  };
}

/** Names of the forbidden things the text contains (empty when it is clean). */
export function forbiddenContent(svg: string): string[] {
  const checks: [string, RegExp][] = [
    ['script', /<script/i],
    ['href', /href\s*=/i],
    ['url()', /url\s*\(/i],
    ['style', /<style/i],
    ['text', /<text/i],
    ['font', /font/i],
    ['event attribute', /\son[a-z]+\s*=/i],
    ['foreignObject', /<foreignObject/i],
    ['image', /<image/i],
  ];
  return checks.filter(([, re]) => re.test(svg)).map(([name]) => name);
}

type Point = [number, number];

/** Subpaths of a path made of M m L l H h V v Z z; each one is a closed polygon. */
function polygons(d: string): Point[][] {
  const tokens = d.match(/[a-zA-Z]|-?\d*\.?\d+(?:e[-+]?\d+)?/g) ?? [];
  const out: Point[][] = [];
  let current: Point[] = [];
  let x = 0;
  let y = 0;
  let startX = 0;
  let startY = 0;
  let i = 0;
  let cmd = '';
  const num = () => Number(tokens[i++]);
  const isCmd = (t: string | undefined) => t !== undefined && /^[a-zA-Z]$/.test(t);
  while (i < tokens.length) {
    if (isCmd(tokens[i])) cmd = tokens[i++] as string;
    switch (cmd) {
      case 'M':
      case 'm': {
        if (current.length > 0) out.push(current);
        const dx = num();
        const dy = num();
        x = cmd === 'm' ? x + dx : dx;
        y = cmd === 'm' ? y + dy : dy;
        startX = x;
        startY = y;
        current = [[x, y]];
        cmd = cmd === 'm' ? 'l' : 'L';
        break;
      }
      case 'L':
      case 'l': {
        const dx = num();
        const dy = num();
        x = cmd === 'l' ? x + dx : dx;
        y = cmd === 'l' ? y + dy : dy;
        current.push([x, y]);
        break;
      }
      case 'H':
      case 'h': {
        const v = num();
        x = cmd === 'h' ? x + v : v;
        current.push([x, y]);
        break;
      }
      case 'V':
      case 'v': {
        const v = num();
        y = cmd === 'v' ? y + v : v;
        current.push([x, y]);
        break;
      }
      case 'Z':
      case 'z':
        x = startX;
        y = startY;
        if (current.length > 0) out.push(current);
        current = [];
        break;
      default:
        throw new Error(`unsupported path command ${cmd}`);
    }
  }
  if (current.length > 0) out.push(current);
  return out;
}

function inside(poly: Point[], px: number, py: number): boolean {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i] as Point;
    const [xj, yj] = poly[j] as Point;
    if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

/** The grid the path draws: result[row][col] is true when the centre of that cell is covered. */
export function drawnGrid(svg: string, cellsPerSide: number): boolean[][] {
  const d = parseSvg(svg).paths[0]?.d ?? '';
  const polys = polygons(d);
  const grid: boolean[][] = [];
  for (let row = 0; row < cellsPerSide; row++) {
    const line: boolean[] = [];
    for (let col = 0; col < cellsPerSide; col++) {
      let covered = 0;
      for (const p of polys) if (inside(p, col + 0.5, row + 0.5)) covered++;
      line.push(covered % 2 === 1);
    }
    grid.push(line);
  }
  return grid;
}

/** Cells where the drawn grid differs from the matrix with its quiet zone light. */
export function gridMismatches(svg: string, m: MatrixLike): number {
  const c = m.size + 2 * QUIET;
  const grid = drawnGrid(svg, c);
  let wrong = 0;
  for (let row = 0; row < c; row++) {
    for (let col = 0; col < c; col++) {
      const r = row - QUIET;
      const k = col - QUIET;
      const dark = r >= 0 && k >= 0 && r < m.size && k < m.size && m.modules[r * m.size + k] === 1;
      if (grid[row]?.[col] !== dark) wrong++;
    }
  }
  return wrong;
}
