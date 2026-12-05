import { buildPayload } from '../core/content';
import { encodeQr } from '../core/encode';
import { getPreset } from '../presets';
import type { Renderer, View } from '../render/renderer';
import type { Store } from './store';

export const DEBOUNCE_MS = 120;

export interface Pipeline {
  getRenderer(): Renderer;
  /** Replace the renderer (flat to relief, or back). The caller owns and disposes the old one. */
  swapRenderer(next: Renderer): Promise<void>;
  dispose(): void;
}

export function createPipeline(
  store: Store,
  renderer: Renderer,
  opts: { specimen: string; onSettled?: (settled: boolean) => void },
): Pipeline {
  let current = renderer;
  let disposed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let job = 0; // the latest setMatrix call; older ones no longer count
  let reportedByRenderer = false;

  const settled = (value: boolean) => opts.onSettled?.(value);

  const bump = () => store.set({ renderGeneration: store.get().renderGeneration + 1 });

  const onRendererView = (view: View) => {
    reportedByRenderer = true;
    try {
      store.set({ view });
    } finally {
      reportedByRenderer = false;
    }
  };
  let unsubscribeView = current.onViewChange(onRendererView);

  /** Hands a matrix to the current renderer; the generation moves only for the latest call. */
  async function show(target: Renderer, matrix: Parameters<Renderer['setMatrix']>[0]) {
    const id = ++job;
    await target.setMatrix(matrix);
    if (disposed || id !== job || target !== current) return;
    bump();
    if (timer === undefined) settled(true);
  }

  function run() {
    timer = undefined;
    const { content, ecc } = store.get();
    const payload =
      content.type === 'text' && content.text.trim() === ''
        ? ({ ok: true, value: opts.specimen } as const)
        : buildPayload(content);
    const encoded = payload.ok ? encodeQr(payload.value, ecc) : payload;
    store.set({ encoded });
    void show(current, encoded.ok ? encoded.value : null);
  }

  current.setPreset(getPreset(store.get().presetId));
  run();

  const unsubscribeStore = store.subscribe((state, prev) => {
    if (disposed) return;
    if (state.content !== prev.content || state.ecc !== prev.ecc) {
      settled(false);
      clearTimeout(timer);
      timer = setTimeout(run, DEBOUNCE_MS);
    }
    if (state.presetId !== prev.presetId) {
      current.setPreset(getPreset(state.presetId));
      queueMicrotask(() => {
        if (!disposed) bump();
      });
    }
    if (state.view !== prev.view && !reportedByRenderer) current.setView(state.view);
  });

  return {
    getRenderer: () => current,
    async swapRenderer(next) {
      unsubscribeView();
      current = next;
      unsubscribeView = next.onViewChange(onRendererView);
      settled(false);
      const { presetId, view, encoded } = store.get();
      next.setPreset(getPreset(presetId));
      next.setView(view);
      store.set({ mode: next.mode });
      await show(next, encoded.ok ? encoded.value : null);
    },
    dispose() {
      disposed = true;
      clearTimeout(timer);
      timer = undefined;
      unsubscribeStore();
      unsubscribeView();
    },
  };
}
