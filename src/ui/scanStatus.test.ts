import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  doneState,
  errorState,
  matrixOf,
  PAYLOAD,
  resultOf,
  stateOf,
} from '../../test/helpers/state';
import { type AppContext, createStore } from '../app/store';
import type { Renderer } from '../render/renderer';
import type { ScanResult } from '../scan/scanCheck';
import { scanStatusView, watchScan } from './scanStatus';

const MARGINAL_TEXT =
  'Reads, with little margin. Try a higher error-correction level or the flat view.';
const SLOW_NOTICE = 'Switched to the flat view to keep things smooth.';
const LOST_NOTICE = 'The 3D view stopped working, so this is the flat view.';

describe('scanStatusView', () => {
  it('shows the content error and stays idle', () => {
    expect(scanStatusView(errorState())).toEqual({
      status: 'idle',
      message: 'Nothing to encode.',
      decodedText: null,
      action: null,
      notice: null,
    });
  });

  it('shows the content error even when an older result is still in the state', () => {
    const old = doneState('pass');
    const view = scanStatusView({ ...old, encoded: errorState().encoded });
    expect(view.status).toBe('idle');
    expect(view.message).toBe('Nothing to encode.');
    expect(view.decodedText).toBeNull();
  });

  it('is idle with an empty message before the first check of valid content', () => {
    const view = scanStatusView(stateOf());
    expect(view.status).toBe('idle');
    expect(view.message).toBe('');
    expect(view.action).toBeNull();
    expect(view.notice).toBeNull();
  });

  it('says "Checking..." while checking', () => {
    const view = scanStatusView(stateOf({ scan: { status: 'checking', generation: 3 } }));
    expect(view.status).toBe('checking');
    expect(view.message).toBe('Checking...');
    expect(view.action).toBeNull();
  });

  it('says "Reads." for a pass and gives the decoded text separately', () => {
    const view = scanStatusView(doneState('pass'));
    expect(view.status).toBe('pass');
    expect(view.message).toBe('Reads.');
    expect(view.decodedText).toBe(PAYLOAD);
    expect(view.action).toBeNull();
  });

  it('warns about little margin for a marginal result', () => {
    const view = scanStatusView(doneState('marginal'));
    expect(view.status).toBe('marginal');
    expect(view.message).toBe(MARGINAL_TEXT);
    expect(view.action).toBeNull();
  });

  it('says the view does not read and offers the flat view after a failure in relief mode', () => {
    const view = scanStatusView(doneState('fail', { mode: 'relief' }));
    expect(view.status).toBe('fail');
    expect(view.message).toBe('This view does not read. The flat version does.');
    expect(view.action).toBe('switch-to-flat');
  });

  it('says the code does not read, with no action, after a failure in flat mode', () => {
    const view = scanStatusView(doneState('fail', { mode: 'flat' }));
    expect(view.status).toBe('fail');
    expect(view.message).toBe('This code does not read.');
    expect(view.action).toBeNull();
    expect(view.decodedText).toBeNull();
  });

  describe('fallback notices', () => {
    it('adds the smoothness notice in flat mode after a slow fallback', () => {
      const view = scanStatusView(doneState('pass', { mode: 'flat', fallbackReason: 'slow' }));
      expect(view.notice).toBe(SLOW_NOTICE);
      expect(view.message).toBe('Reads.');
    });

    it('adds the stopped-3D notice in flat mode after a lost context', () => {
      const view = scanStatusView(
        doneState('pass', { mode: 'flat', fallbackReason: 'context-lost' }),
      );
      expect(view.notice).toBe(LOST_NOTICE);
    });

    it('shows the notice with a failed or checking status too', () => {
      expect(
        scanStatusView(doneState('fail', { mode: 'flat', fallbackReason: 'slow' })).notice,
      ).toBe(SLOW_NOTICE);
      const checking = stateOf({
        mode: 'flat',
        fallbackReason: 'slow',
        scan: { status: 'checking', generation: 3 },
      });
      expect(scanStatusView(checking).notice).toBe(SLOW_NOTICE);
    });

    it('shows no notice in relief mode', () => {
      for (const reason of ['slow', 'context-lost'] as const) {
        const view = scanStatusView(doneState('pass', { mode: 'relief', fallbackReason: reason }));
        expect(view.notice, reason).toBeNull();
      }
    });

    it('shows no notice when there is no fallback reason', () => {
      expect(scanStatusView(doneState('pass', { mode: 'flat' })).notice).toBeNull();
    });
  });
});

describe('watchScan', () => {
  const IMAGE = { width: 1, height: 1, data: new Uint8ClampedArray(4) } as unknown as ImageData;

  function setup(opts?: { delayMs?: number; onError?: (e: unknown) => void }) {
    const store = createStore(stateOf({ renderGeneration: 0 }));
    const renderer = { captureTop: vi.fn(() => IMAGE) };
    let current = renderer as unknown as Renderer;
    const ctx: AppContext = { store, getRenderer: () => current };
    const run = vi.fn(
      async (capture: (sizePx: number) => ImageData, _matrix: unknown): Promise<ScanResult> => {
        capture(384);
        return resultOf('pass');
      },
    );
    const stop = watchScan(ctx, run, opts);
    return {
      store,
      renderer,
      run,
      stop,
      swapRenderer(next: { captureTop: () => ImageData }) {
        current = next as unknown as Renderer;
      },
    };
  }

  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('shows checking for the new generation at once and does not run yet', async () => {
    const { store, run } = setup();
    store.set({ renderGeneration: 1 });
    expect(store.get().scan).toEqual({ status: 'checking', generation: 1 });
    await vi.advanceTimersByTimeAsync(149);
    expect(run).not.toHaveBeenCalled();
  });

  it('runs the check after 150 ms with the current matrix and the renderer capture', async () => {
    const { store, renderer, run } = setup();
    store.set({ renderGeneration: 1 });
    await vi.advanceTimersByTimeAsync(150);
    expect(run).toHaveBeenCalledTimes(1);
    const [capture, matrix] = run.mock.calls[0] ?? [];
    const encoded = store.get().encoded;
    expect(encoded.ok && matrix === encoded.value).toBe(true);
    expect(renderer.captureTop).toHaveBeenCalledWith(384);
    expect(capture?.(100)).toBe(IMAGE);
  });

  it('captures through the renderer that is current when the check runs', async () => {
    const { store, renderer, run, swapRenderer } = setup();
    store.set({ renderGeneration: 1 });
    const later = { captureTop: vi.fn(() => IMAGE) };
    swapRenderer(later);
    await vi.advanceTimersByTimeAsync(150);
    expect(run).toHaveBeenCalledTimes(1);
    expect(later.captureTop).toHaveBeenCalledTimes(1);
    expect(renderer.captureTop).not.toHaveBeenCalled();
  });

  it('writes the result as done for that generation', async () => {
    const { store, run } = setup();
    store.set({ renderGeneration: 1 });
    await vi.advanceTimersByTimeAsync(150);
    const state = store.get().scan;
    expect(state.status).toBe('done');
    if (state.status !== 'done') return;
    expect(state.generation).toBe(1);
    expect(state.result.verdict).toBe('pass');
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('honours a different delay', async () => {
    const { store, run } = setup({ delayMs: 40 });
    store.set({ renderGeneration: 1 });
    await vi.advanceTimersByTimeAsync(39);
    expect(run).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('cancels the older check when a newer generation arrives during the wait', async () => {
    const { store, run } = setup();
    store.set({ renderGeneration: 1 });
    await vi.advanceTimersByTimeAsync(100);
    store.set({ renderGeneration: 2 });
    expect(store.get().scan).toEqual({ status: 'checking', generation: 2 });
    await vi.advanceTimersByTimeAsync(100); // 200 ms after the first, 100 after the second
    expect(run).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(50);
    expect(run).toHaveBeenCalledTimes(1);
    const state = store.get().scan;
    expect(state.status === 'done' && state.generation === 2).toBe(true);
  });

  it('discards a result that arrives after the generation has moved on', async () => {
    const store = createStore(stateOf({ renderGeneration: 0 }));
    const ctx: AppContext = {
      store,
      getRenderer: () => ({ captureTop: () => IMAGE }) as unknown as Renderer,
    };
    const pending: ((r: ScanResult) => void)[] = [];
    const run = vi.fn(() => new Promise<ScanResult>((resolve) => pending.push(resolve)));
    watchScan(ctx, run);

    store.set({ renderGeneration: 1 });
    await vi.advanceTimersByTimeAsync(150);
    expect(run).toHaveBeenCalledTimes(1);

    store.set({ renderGeneration: 2 });
    pending[0]?.(resultOf('pass'));
    await vi.advanceTimersByTimeAsync(0);
    expect(store.get().scan).toEqual({ status: 'checking', generation: 2 });

    await vi.advanceTimersByTimeAsync(150);
    expect(run).toHaveBeenCalledTimes(2);
    pending[1]?.(resultOf('marginal'));
    await vi.advanceTimersByTimeAsync(0);
    const state = store.get().scan;
    expect(state.status === 'done' && state.generation === 2).toBe(true);
    expect(state.status === 'done' && state.result.verdict).toBe('marginal');
  });

  it('goes back to idle when the content is in error and runs nothing', async () => {
    const { store, run } = setup();
    store.set({ renderGeneration: 1 });
    store.set({ encoded: errorState().encoded, renderGeneration: 2 });
    expect(store.get().scan).toEqual({ status: 'idle' });
    await vi.advanceTimersByTimeAsync(500);
    expect(run).not.toHaveBeenCalled();
    expect(store.get().scan).toEqual({ status: 'idle' });
  });

  it('discards a result that arrives after the content went into error', async () => {
    const store = createStore(stateOf({ renderGeneration: 0 }));
    const ctx: AppContext = {
      store,
      getRenderer: () => ({ captureTop: () => IMAGE }) as unknown as Renderer,
    };
    let finish: (r: ScanResult) => void = () => {};
    const run = vi.fn(() => new Promise<ScanResult>((resolve) => (finish = resolve)));
    watchScan(ctx, run);
    store.set({ renderGeneration: 1 });
    await vi.advanceTimersByTimeAsync(150);
    store.set({ encoded: errorState().encoded, renderGeneration: 2 });
    finish(resultOf('pass'));
    await vi.advanceTimersByTimeAsync(0);
    expect(store.get().scan).toEqual({ status: 'idle' });
  });

  it('leaves the scan idle and reports the error when the check throws', async () => {
    const onError = vi.fn();
    const store = createStore(stateOf({ renderGeneration: 0 }));
    const ctx: AppContext = {
      store,
      getRenderer: () => ({ captureTop: () => IMAGE }) as unknown as Renderer,
    };
    const failure = new Error('decoder could not load');
    watchScan(ctx, async () => Promise.reject(failure), { onError });
    store.set({ renderGeneration: 1 });
    await vi.advanceTimersByTimeAsync(150);
    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError).toHaveBeenCalledWith(failure);
    expect(store.get().scan).toEqual({ status: 'idle' });
  });

  it('does not throw an unhandled rejection when the check throws and there is no onError', async () => {
    const store = createStore(stateOf({ renderGeneration: 0 }));
    const ctx: AppContext = {
      store,
      getRenderer: () => ({ captureTop: () => IMAGE }) as unknown as Renderer,
    };
    watchScan(ctx, async () => Promise.reject(new Error('boom')));
    store.set({ renderGeneration: 1 });
    await vi.advanceTimersByTimeAsync(150);
    expect(store.get().scan).toEqual({ status: 'idle' });
  });

  it('shows checking but waits for the next generation when only the matrix changes', async () => {
    const { store, run } = setup();
    store.set({ renderGeneration: 1 });
    await vi.advanceTimersByTimeAsync(150);
    expect(run).toHaveBeenCalledTimes(1);
    expect(store.get().scan.status).toBe('done');

    store.set({ encoded: { ok: true, value: matrixOf('https://example.com/other') } });
    expect(store.get().scan.status).toBe('checking');
    await vi.advanceTimersByTimeAsync(1000);
    expect(run).toHaveBeenCalledTimes(1);
    expect(store.get().scan.status).toBe('checking');

    store.set({ renderGeneration: 2 });
    await vi.advanceTimersByTimeAsync(149);
    expect(run).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(run).toHaveBeenCalledTimes(2);
    const state = store.get().scan;
    expect(state.status === 'done' && state.generation === 2).toBe(true);
  });

  it('shows checking but waits for the next generation when only the mode changes', async () => {
    const { store, run } = setup();
    store.set({ renderGeneration: 1 });
    await vi.advanceTimersByTimeAsync(150);
    expect(run).toHaveBeenCalledTimes(1);

    store.set({ mode: 'relief' });
    expect(store.get().scan.status).toBe('checking');
    await vi.advanceTimersByTimeAsync(1000);
    expect(run).toHaveBeenCalledTimes(1);
    expect(store.get().scan.status).toBe('checking');

    store.set({ renderGeneration: 2 });
    await vi.advanceTimersByTimeAsync(150);
    expect(run).toHaveBeenCalledTimes(2);
    const state = store.get().scan;
    expect(state.status === 'done' && state.generation === 2).toBe(true);
  });

  it('does nothing when the generation does not change', async () => {
    const { store, run } = setup();
    store.set({ view: 'top' });
    await vi.advanceTimersByTimeAsync(500);
    expect(run).not.toHaveBeenCalled();
    expect(store.get().scan).toEqual({ status: 'idle' });
  });

  it('stops watching, and drops a pending check, once unsubscribed', async () => {
    const { store, run, stop } = setup();
    store.set({ renderGeneration: 1 });
    stop();
    await vi.advanceTimersByTimeAsync(500);
    expect(run).not.toHaveBeenCalled();
    store.set({ renderGeneration: 2 });
    await vi.advanceTimersByTimeAsync(500);
    expect(run).not.toHaveBeenCalled();
    expect(store.get().scan.status).not.toBe('done');
  });
});
