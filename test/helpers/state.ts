// Application states for tests of the pure status and gating functions.
import type { AppState } from '../../src/app/store';
import { encodeQr, type QrMatrix } from '../../src/core/encode';
import type { ScanResult, ScanVerdict } from '../../src/scan/scanCheck';

export function matrixOf(payload: string): QrMatrix {
  const r = encodeQr(payload, 'M');
  if (!r.ok) throw new Error(r.error.code);
  return r.value;
}

export const PAYLOAD = 'https://example.com/relief';

export function resultOf(verdict: ScanVerdict, decodedText: string | null = PAYLOAD): ScanResult {
  return {
    verdict,
    decodedText: verdict === 'fail' ? null : decodedText,
    fullSize: verdict !== 'fail',
    stress: verdict === 'pass',
    contrast: verdict === 'marginal' ? 0.3 : 0.8,
    elapsedMs: 5,
  };
}

/** A valid-content state; `patch` overrides any field. */
export function stateOf(patch: Partial<AppState> = {}): AppState {
  return {
    content: { type: 'text', text: PAYLOAD },
    ecc: 'M',
    presetId: 'plaster',
    view: 'orbit',
    mode: 'flat',
    encoded: { ok: true, value: matrixOf(PAYLOAD) },
    renderGeneration: 3,
    scan: { status: 'idle' },
    ...patch,
  };
}

export function errorState(patch: Partial<AppState> = {}): AppState {
  return stateOf({
    content: { type: 'text', text: '' },
    encoded: { ok: false, error: { code: 'EMPTY', message: 'Nothing to encode.' } },
    ...patch,
  });
}

export function doneState(
  verdict: ScanVerdict,
  patch: Partial<AppState> = {},
  generation = 3,
): AppState {
  return stateOf({
    renderGeneration: generation,
    scan: { status: 'done', generation, result: resultOf(verdict) },
    ...patch,
  });
}
