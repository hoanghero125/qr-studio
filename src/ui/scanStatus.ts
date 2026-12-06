import type { AppContext, AppState, Mount, ScanSubject } from '../app/store';
import type { Content } from '../core/content';
import type { QrMatrix } from '../core/encode';
import { checkScan, type ScanResult } from '../scan/scanCheck';

export interface ScanStatusView {
  status: 'idle' | 'checking' | 'pass' | 'marginal' | 'fail';
  message: string;
  decodedText: string | null;
  action: 'switch-to-flat' | null;
  notice: string | null;
}

const MARGINAL = 'Reads, with little margin. Try a higher error-correction level or the flat view.';
const NOTICES = {
  slow: 'Switched to the flat view to keep things smooth.',
  'context-lost': 'The 3D view stopped working, so this is the flat view.',
} as const;
const COULD_NOT_RUN = 'The scan check could not run.';
const DEFAULT_DELAY_MS = 150;
// After a preset change the check waits out the 400 ms dissolve with room to spare (the capture
// can hold the main thread for a second on a slow rasteriser and would freeze it half way); the
// first check of a page load waits the same, so it does not meet the first thing typed.
const SLOW_DELAY_MS = 1200;

export function subjectOf(content: Content): ScanSubject {
  return content.type === 'wifi' ? { type: 'wifi', ssid: content.ssid } : { type: 'text' };
}

/** A result without a recorded subject may only show text that is not a Wi-Fi payload. */
function shownText(decoded: string | null, of: ScanSubject | undefined): string | null {
  return of === undefined && decoded?.startsWith('WIFI:') ? null : decoded;
}

/** What `#scan-status` shows for a state: pure. */
export function scanStatusView(state: AppState): ScanStatusView {
  const notice =
    state.mode === 'flat' && state.fallbackReason ? NOTICES[state.fallbackReason] : null;
  const view = (
    status: ScanStatusView['status'],
    message: string,
    extra: Partial<Pick<ScanStatusView, 'decodedText' | 'action'>> = {},
  ): ScanStatusView => ({ status, message, decodedText: null, action: null, notice, ...extra });

  if (!state.encoded.ok) return view('idle', state.encoded.error.message);
  const scan = state.scan;
  if (scan.status === 'idle') return view('idle', '');
  if (scan.status === 'checking') return view('checking', 'Checking...');
  const subject = scan.of ?? subjectOf(state.content);
  switch (scan.result.verdict) {
    case 'pass':
      // A Wi-Fi code is named by its network: the password is never written into the page. What
      // is shown follows what the result was made for, not what has been typed since.
      if (subject.type === 'wifi') {
        return view('pass', `Reads: Wi-Fi network "${subject.ssid}"`);
      }
      return view('pass', 'Reads.', { decodedText: shownText(scan.result.decodedText, scan.of) });
    case 'marginal':
      return view('marginal', MARGINAL);
    case 'fail':
      return state.mode === 'relief'
        ? view('fail', 'This view does not read. The flat version does.', {
            action: 'switch-to-flat',
          })
        : view('fail', 'This code does not read.');
  }
}

/** Runs a check whenever the picture has changed and settled, and writes the outcome to the store. */
export function watchScan(
  ctx: AppContext,
  run: (capture: (sizePx: number) => ImageData, matrix: QrMatrix) => Promise<ScanResult>,
  opts: { delayMs?: number; slowDelayMs?: number; onError?: (error: unknown) => void } = {},
): () => void {
  const { store } = ctx;
  const delayMs = opts.delayMs ?? DEFAULT_DELAY_MS;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let ticket = 0; // the latest request; older checks no longer count
  // What the matrix in `encoded` was built from: the pipeline reads the content at the moment it
  // stores `encoded`, so the two always belong together, whatever the timers do.
  let subject = subjectOf(store.get().content);
  let slow = true; // the first check, and the one after a preset change, wait longer

  const current = (generation: number, id: number) =>
    id === ticket && store.get().renderGeneration === generation && store.get().encoded.ok;

  async function check(generation: number, id: number, matrix: QrMatrix, of: ScanSubject) {
    try {
      const result = await run((sizePx) => ctx.getRenderer().captureTop(sizePx), matrix);
      if (current(generation, id)) store.set({ scan: { status: 'done', generation, result, of } });
    } catch (error) {
      if (!current(generation, id)) return;
      store.set({ scan: { status: 'idle' } });
      opts.onError?.(error);
    }
  }

  const unsubscribe = store.subscribe((state, prev) => {
    const generationChanged = state.renderGeneration !== prev.renderGeneration;
    // New content or the other renderer: the picture is still changing, so whatever was
    // checked no longer counts, but the next check waits for the generation to rise.
    const pictureChanging =
      state.encoded !== prev.encoded ||
      state.mode !== prev.mode ||
      state.content !== prev.content ||
      state.ecc !== prev.ecc;
    if (state.encoded !== prev.encoded) subject = subjectOf(state.content);
    if (state.presetId !== prev.presetId) slow = true;
    if (!generationChanged && !pictureChanging) return;
    clearTimeout(timer);
    const id = ++ticket;
    const { encoded, renderGeneration: generation } = state;
    if (!encoded.ok) {
      store.set({ scan: { status: 'idle' } });
      return;
    }
    store.set({ scan: { status: 'checking', generation } });
    if (generationChanged) {
      const wait = slow ? (opts.slowDelayMs ?? delayMs) : delayMs;
      slow = false;
      const of = subject;
      timer = setTimeout(() => void check(generation, id, encoded.value, of), wait);
    }
  });

  return () => {
    unsubscribe();
    clearTimeout(timer);
    ticket++;
  };
}

export const mountScanStatus: Mount = (root, ctx) => {
  let failed = false; // the last check threw

  watchScan(ctx, (capture, m) => checkScan(capture, m), {
    slowDelayMs: SLOW_DELAY_MS,
    onError: () => {
      failed = true;
      render();
    },
  });

  function render() {
    const state = ctx.store.get();
    const view = scanStatusView(state);
    const scan = state.scan;
    root.dataset.status = view.status;
    if (scan.status === 'done') root.dataset.contrast = scan.result.contrast.toFixed(3);
    else delete root.dataset.contrast;
    if (scan.status === 'idle') delete root.dataset.generation;
    else root.dataset.generation = String(scan.generation);

    const parts: HTMLElement[] = [];
    const text = (className: string, content: string) => {
      const el = document.createElement('span');
      el.className = className;
      el.textContent = content;
      parts.push(el);
    };
    const message =
      failed && scan.status === 'idle' && state.encoded.ok ? COULD_NOT_RUN : view.message;
    if (message !== '') text('scan-message', message);
    if (view.decodedText !== null) text('scan-decoded', view.decodedText);
    if (view.notice) text('scan-notice', view.notice);
    if (view.action) {
      const button = document.createElement('button');
      button.type = 'button';
      button.id = 'scan-to-flat';
      button.textContent = 'Switch to flat';
      button.addEventListener('click', () => document.getElementById('view-flat')?.click());
      parts.push(button);
    }
    root.replaceChildren(...parts);
  }

  ctx.store.subscribe((state, prev) => {
    if (state.scan.status === 'checking') failed = false;
    if (state !== prev) render();
  });
  render();
};
