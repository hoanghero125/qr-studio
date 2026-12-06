import { encode, QrCodeDataType } from 'uqr';
import type { ContentError } from './content';
import type { Result } from './result';

export type Ecc = 'L' | 'M' | 'Q' | 'H';
export const DEFAULT_ECC: Ecc = 'M';
export const MAX_VERSION = 20; // 97 x 97 modules
export const QUIET_ZONE = 4; // modules, on every side, always

export type ModuleKind = 0 | 1 | 2 | 3; // 0 data, 1 finder, 2 timing, 3 alignment or other function pattern

export interface QrMatrix {
  readonly payload: string; // exactly what was encoded
  readonly version: number; // 1..MAX_VERSION
  readonly ecc: Ecc; // the level asked for; never boosted
  readonly size: number; // modules per side, without quiet zone (17 + 4 * version)
  readonly modules: Uint8Array; // length size*size, row-major, 1 = dark
  readonly kinds: Uint8Array; // length size*size, row-major, ModuleKind
}

function kindOf(type: QrCodeDataType): ModuleKind {
  switch (type) {
    case QrCodeDataType.Data:
      return 0;
    case QrCodeDataType.Position:
      return 1;
    case QrCodeDataType.Timing:
      return 2;
    default:
      return 3;
  }
}

// Version 20 at level L holds at most 2061 numeric digits, the densest mode; every UTF-16 unit
// of the payload costs at least one digit, so a longer payload can never fit.
const MAX_PAYLOAD_LENGTH = 2061;
const TOO_LONG_MESSAGE = 'This is too long to fit in a QR code at this error-correction level.';
const LONE_SURROGATE = /\p{Surrogate}/u;

export function encodeQr(payload: string, ecc: Ecc): Result<QrMatrix, ContentError> {
  if (payload === '') return { ok: false, error: { code: 'EMPTY', message: 'Nothing to encode.' } };
  if (payload.length > MAX_PAYLOAD_LENGTH) {
    return { ok: false, error: { code: 'TOO_LONG', message: TOO_LONG_MESSAGE } };
  }
  if (LONE_SURROGATE.test(payload)) {
    return {
      ok: false,
      error: { code: 'INVALID_TEXT', message: 'This text contains a broken character.' },
    };
  }

  let qr: ReturnType<typeof encode>;
  try {
    qr = encode(payload, { ecc, border: 0, maxVersion: MAX_VERSION, boostEcc: false });
  } catch (e) {
    if (e instanceof RangeError && e.message === 'Data too long') {
      return { ok: false, error: { code: 'TOO_LONG', message: TOO_LONG_MESSAGE } };
    }
    throw e;
  }

  const { size, version } = qr;
  const modules = new Uint8Array(size * size);
  const kinds = new Uint8Array(size * size);
  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) {
      modules[row * size + col] = qr.data[row]?.[col] ? 1 : 0;
      kinds[row * size + col] = kindOf(qr.types[row]?.[col] ?? QrCodeDataType.Data);
    }
  }
  return { ok: true, value: { payload, version, ecc, size, modules, kinds } };
}
