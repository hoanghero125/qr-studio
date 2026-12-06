import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { doneState, matrixOf, resultOf, stateOf } from '../../test/helpers/state';
import { type AppContext, createStore } from '../app/store';
import type { Content } from '../core/content';
import type { Renderer } from '../render/renderer';
import { scanStatusView, watchScan } from './scanStatus';

const PASSWORD = 'hunter2-secret';
const WIFI: Content = {
  type: 'wifi',
  ssid: 'Cafe Luna',
  password: PASSWORD,
  security: 'WPA',
  hidden: false,
};
const WIFI_PAYLOAD = `WIFI:T:WPA;S:Cafe Luna;P:${PASSWORD};;`;

describe('scanStatusView follows what the result was made for', () => {
  it('names the network after the content has been switched to text', () => {
    const view = scanStatusView(
      doneState('pass', {
        content: { type: 'text', text: '' },
        scan: {
          status: 'done',
          generation: 3,
          result: resultOf('pass', WIFI_PAYLOAD),
          of: { type: 'wifi', ssid: 'Cafe Luna' },
        },
      }),
    );
    expect(view.message).toBe('Reads: Wi-Fi network "Cafe Luna"');
    expect(view.decodedText).toBeNull();
    expect(JSON.stringify(view)).not.toContain(PASSWORD);
  });

  it('shows the text of a result made for text even if the content is now Wi-Fi', () => {
    const view = scanStatusView(
      doneState('pass', {
        content: WIFI,
        scan: {
          status: 'done',
          generation: 3,
          result: resultOf('pass', 'https://example.com/relief'),
          of: { type: 'text' },
        },
      }),
    );
    expect(view.decodedText).toBe('https://example.com/relief');
  });

  it('never shows a Wi-Fi payload when the result has no recorded subject', () => {
    const view = scanStatusView(
      doneState('pass', {
        content: { type: 'text', text: '' },
        scan: { status: 'done', generation: 3, result: resultOf('pass', WIFI_PAYLOAD) },
      }),
    );
    expect(view.decodedText).toBeNull();
  });
});

describe('watchScan records the subject and reacts to content', () => {
  const IMAGE = { width: 1, height: 1, data: new Uint8ClampedArray(4) } as unknown as ImageData;

  function setup(content: Content = WIFI, opts?: { delayMs?: number; slowDelayMs?: number }) {
    const store = createStore(
      stateOf({
        renderGeneration: 0,
        content,
        encoded: { ok: true, value: matrixOf(WIFI_PAYLOAD) },
      }),
    );
    const renderer = { captureTop: vi.fn(() => IMAGE) } as unknown as Renderer;
    const ctx: AppContext = { store, getRenderer: () => renderer };
    const run = vi.fn(async () => resultOf('pass', WIFI_PAYLOAD));
    watchScan(ctx, run, opts);
    return { store, run };
  }

  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('stores the network name, never the password, with the result', async () => {
    const { store } = setup();
    store.set({ renderGeneration: 1 });
    await vi.advanceTimersByTimeAsync(150);
    const scan = store.get().scan;
    expect(scan.status).toBe('done');
    if (scan.status !== 'done') return;
    expect(scan.of).toEqual({ type: 'wifi', ssid: 'Cafe Luna' });
    expect(JSON.stringify(scan.of)).not.toContain(PASSWORD);
  });

  async function checked() {
    const made = setup();
    made.store.set({ renderGeneration: 1 });
    await vi.advanceTimersByTimeAsync(150);
    expect(made.store.get().scan.status).toBe('done');
    return made;
  }

  it('goes to checking at once when the content changes', async () => {
    const { store } = await checked();
    store.set({ content: { type: 'text', text: 'x' } });
    expect(store.get().scan).toEqual({ status: 'checking', generation: 1 });
    expect(scanStatusView(store.get()).message).toBe('Checking...');
  });

  it('goes to checking at once when the error-correction level changes', async () => {
    const { store } = await checked();
    store.set({ ecc: 'H' });
    expect(store.get().scan.status).toBe('checking');
  });

  it('waits longer for the first check and after a preset change, not after typing', async () => {
    const { store, run } = setup(WIFI, { delayMs: 50, slowDelayMs: 400 });
    store.set({ renderGeneration: 1 });
    await vi.advanceTimersByTimeAsync(399);
    expect(run).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(run).toHaveBeenCalledTimes(1);

    store.set({ renderGeneration: 2 });
    await vi.advanceTimersByTimeAsync(50);
    expect(run).toHaveBeenCalledTimes(2);

    store.set({ presetId: 'obsidian' });
    store.set({ renderGeneration: 3 });
    await vi.advanceTimersByTimeAsync(399);
    expect(run).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(run).toHaveBeenCalledTimes(3);
  });
});

describe('the subject belongs to the matrix, not to the timers', () => {
  const IMAGE = { width: 1, height: 1, data: new Uint8ClampedArray(4) } as unknown as ImageData;

  it('never writes a Wi-Fi payload when the content changed but the matrix is still the old one', async () => {
    vi.useFakeTimers();
    try {
      const store = createStore(
        stateOf({
          renderGeneration: 0,
          content: WIFI,
          encoded: { ok: true, value: matrixOf(WIFI_PAYLOAD) },
        }),
      );
      const renderer = { captureTop: vi.fn(() => IMAGE) } as unknown as Renderer;
      const ctx: AppContext = { store, getRenderer: () => renderer };
      watchScan(ctx, async () => resultOf('pass', WIFI_PAYLOAD), { delayMs: 10, slowDelayMs: 10 });
      // The text arrives; the pipeline has not stored a new matrix yet, but the picture settles
      // again (an old render resolving) and a check is queued for the old matrix.
      store.set({ content: { type: 'text', text: 'hello' } });
      store.set({ renderGeneration: 1 });
      await vi.advanceTimersByTimeAsync(10);
      const view = scanStatusView(store.get());
      expect(view.message).toBe('Reads: Wi-Fi network "Cafe Luna"');
      expect(JSON.stringify(view)).not.toContain('WIFI:');
      expect(JSON.stringify(view)).not.toContain(PASSWORD);
    } finally {
      vi.useRealTimers();
    }
  });
});
