import { type QrMatrix, QUIET_ZONE } from '../core/encode';
import { cells, isDark } from '../core/matrix';

const SVG_NS = 'http://www.w3.org/2000/svg';

/** Horizontal runs of dark modules, merged per row and offset by the quiet zone. */
function runsPath(m: QrMatrix): string {
  const parts: string[] = [];
  for (let row = 0; row < m.size; row++) {
    let col = 0;
    while (col < m.size) {
      if (!isDark(m, row, col)) {
        col++;
        continue;
      }
      const start = col;
      while (isDark(m, row, col)) col++;
      parts.push(`M${start + QUIET_ZONE} ${row + QUIET_ZONE}h${col - start}v1h-${col - start}z`);
    }
  }
  return parts.join('');
}

/** The flat code as a standalone SVG: paper rectangle and one ink path, ten pixels per module. */
export function matrixToSvg(m: QrMatrix, colors: { ink: string; paper: string }): string {
  const c = cells(m);
  return (
    `<svg xmlns="${SVG_NS}" viewBox="0 0 ${c} ${c}" width="${c * 10}" height="${c * 10}" ` +
    `shape-rendering="crispEdges"><rect width="${c}" height="${c}" fill="${colors.paper}"/>` +
    `<path fill="${colors.ink}" d="${runsPath(m)}"/></svg>`
  );
}
