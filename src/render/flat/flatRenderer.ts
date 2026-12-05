import { type QrMatrix, QUIET_ZONE } from '../../core/encode';
import { cells, isDark } from '../../core/matrix';
import type { Preset } from '../../presets/types';
import type { Renderer, RendererOptions } from '../renderer';

const FADE_MS = 160;
const REDUCED_FADE_MS = 120;
const SVG_NS = 'http://www.w3.org/2000/svg';

function parseHex(color: string): [number, number, number] {
  const n = Number.parseInt(color.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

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

function buildSvg(m: QrMatrix, ink: string, paper: string): SVGSVGElement {
  const c = cells(m);
  const host = document.createElement('div');
  host.innerHTML =
    `<svg xmlns="${SVG_NS}" viewBox="0 0 ${c} ${c}" width="${c * 10}" height="${c * 10}" ` +
    `shape-rendering="crispEdges"><rect width="${c}" height="${c}" fill="${paper}"/>` +
    `<path fill="${ink}" d="${runsPath(m)}"/></svg>`;
  const svg = host.firstElementChild as SVGSVGElement;
  svg.style.position = 'absolute'; // size and place: the page's stylesheet
  return svg;
}

export function createFlatRenderer(stage: HTMLElement, opts: RendererOptions): Renderer {
  const fadeMs = opts.reducedMotion ? REDUCED_FADE_MS : FADE_MS;
  let ink = '#000000';
  let paper = '#ffffff';
  let matrix: QrMatrix | null = null;
  let shown: SVGSVGElement | null = null; // the code on stage
  let fading: SVGSVGElement[] = []; // codes on their way out
  let timer: ReturnType<typeof setTimeout> | undefined;
  let release: (() => void) | undefined;

  /** Ends a running cross-fade at once and resolves its promise. */
  function finishFade() {
    clearTimeout(timer);
    for (const svg of fading) svg.remove();
    fading = [];
    if (shown) {
      shown.style.transition = 'none';
      shown.style.opacity = '1';
    }
    release?.();
    release = undefined;
  }

  return {
    mode: 'flat',

    setMatrix(next) {
      finishFade();
      matrix = next;
      const incoming = next ? buildSvg(next, ink, paper) : null;
      if (shown) fading.push(shown);
      shown = incoming;
      return new Promise<void>((resolve) => {
        release = resolve;
        if (incoming) {
          incoming.style.opacity = '0';
          stage.append(incoming);
        }
        for (const svg of [...fading, ...(incoming ? [incoming] : [])]) {
          svg.style.transition = `opacity ${fadeMs}ms linear`;
        }
        void stage.offsetWidth; // start the transition from the opacity set above
        if (incoming) incoming.style.opacity = '1';
        for (const svg of fading) svg.style.opacity = '0';
        timer = setTimeout(finishFade, fadeMs);
      });
    },

    setPreset(preset: Preset) {
      ink = preset.ink;
      paper = preset.paper;
      for (const svg of stage.querySelectorAll('svg')) {
        svg.querySelector('rect')?.setAttribute('fill', paper);
        svg.querySelector('path')?.setAttribute('fill', ink);
      }
    },

    setView() {},

    onViewChange() {
      return () => {};
    },

    captureTop(sizePx) {
      const c = matrix ? cells(matrix) : 1;
      const inkRgb = parseHex(ink);
      const paperRgb = parseHex(paper);
      const data = new Uint8ClampedArray(sizePx * sizePx * 4);
      for (let y = 0; y < sizePx; y++) {
        const row = Math.floor((y * c) / sizePx) - QUIET_ZONE;
        for (let x = 0; x < sizePx; x++) {
          const col = Math.floor((x * c) / sizePx) - QUIET_ZONE;
          const [r, g, b] = matrix && isDark(matrix, row, col) ? inkRgb : paperRgb;
          const i = (y * sizePx + x) * 4;
          data[i] = r;
          data[i + 1] = g;
          data[i + 2] = b;
          data[i + 3] = 255;
        }
      }
      return new ImageData(data, sizePx, sizePx);
    },

    dispose() {
      finishFade();
      shown?.remove();
      shown = null;
    },
  };
}
