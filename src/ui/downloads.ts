import type { AppState, Mount } from '../app/store';
import type { QrMatrix } from '../core/encode';
import { downloadBlob, fileName } from '../export/download';
import { exportPng } from '../export/png';
import { matrixToStl, stlDimensions } from '../export/stl';
import { matrixToSvg } from '../export/svg';
import { getPreset } from '../presets';

export interface DownloadGates {
  png: boolean;
  svg: boolean;
  stl: boolean;
}

const OFF: DownloadGates = { png: false, svg: false, stl: false };
const HINT = 'Print the blocks darker than the base. Change filament at 2.0 mm.';

/** Which downloads are allowed for a state: pure. */
export function downloadGates(state: AppState): DownloadGates {
  const { scan } = state;
  if (!state.encoded.ok || scan.status !== 'done') return OFF;
  if (scan.generation !== state.renderGeneration) return OFF;
  switch (scan.result.verdict) {
    case 'pass':
    case 'marginal':
      return { png: true, svg: true, stl: true };
    case 'fail':
      return state.mode === 'relief' ? { png: false, svg: true, stl: true } : OFF;
  }
}

/** "E × E × 3.2 mm": at most one decimal, a trailing .0 dropped. */
export function stlInfoText(m: QrMatrix): string {
  const { edgeMm, heightMm } = stlDimensions(m);
  const fmt = (v: number) => String(Math.round(v * 10) / 10);
  return `${fmt(edgeMm)} × ${fmt(edgeMm)} × ${fmt(heightMm)} mm`;
}

export const mountDownloads: Mount = (root, ctx) => {
  const button = (id: string) => root.querySelector<HTMLButtonElement>(`#${id}`);
  const png = button('download-png');
  const svg = button('download-svg');
  const stl = button('download-stl');
  const info = root.querySelector<HTMLElement>('#stl-info');

  if (info) {
    const hint = document.createElement('p');
    hint.className = 'stl-hint';
    hint.textContent = HINT;
    info.after(hint);
  }

  function update() {
    const state = ctx.store.get();
    const gates = downloadGates(state);
    if (png) png.disabled = !gates.png;
    if (svg) svg.disabled = !gates.svg;
    if (stl) stl.disabled = !gates.stl;
    if (info) info.textContent = state.encoded.ok ? stlInfoText(state.encoded.value) : '';
  }

  /** The matrix on show, or null when a click arrives while the content is in error. */
  const matrix = () => {
    const { encoded } = ctx.store.get();
    return encoded.ok ? encoded.value : null;
  };

  png?.addEventListener('click', async () => {
    downloadBlob(await exportPng(ctx.getRenderer()), fileName('png'));
  });
  svg?.addEventListener('click', () => {
    const m = matrix();
    if (!m) return;
    const { ink, paper } = getPreset(ctx.store.get().presetId);
    const text = matrixToSvg(m, { ink, paper });
    downloadBlob(new Blob([text], { type: 'image/svg+xml' }), fileName('svg'));
  });
  stl?.addEventListener('click', () => {
    const m = matrix();
    if (!m) return;
    downloadBlob(new Blob([matrixToStl(m)], { type: 'model/stl' }), fileName('stl'));
  });

  ctx.store.subscribe(update);
  update();
};
