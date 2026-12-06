import { describe, expect, it } from 'vitest';
import { CORPUS } from '../../test/fixtures/corpus';
import { decodeRgba } from '../../test/helpers/decodeRgba';
import { buildPayload } from './content';
import { type Ecc, encodeQr, type QrMatrix } from './encode';
import { rasterize } from './matrix';

const LEVELS: readonly Ecc[] = ['L', 'M', 'Q', 'H'];
const PX_PER_CELL = 4;
const TIMEOUT_MS = 30_000;

function encodeOk(payload: string, ecc: Ecc): QrMatrix {
  const r = encodeQr(payload, ecc);
  if (!r.ok) throw new Error(`expected a matrix, got ${r.error.code}`);
  return r.value;
}

async function decodeBytes(m: QrMatrix, ink: string, paper: string) {
  return decodeRgba(rasterize(m, PX_PER_CELL, ink, paper));
}

describe('corpus', () => {
  it('has the four expected entries', () => {
    expect(CORPUS).toHaveLength(4);
  });

  it('has a 300-character text', () => {
    const entry = CORPUS.find((e) => e.name.includes('300'));
    expect(entry?.payload.length).toBe(300);
  });

  it('has a Wi-Fi payload', () => {
    expect(CORPUS.some((e) => e.payload.startsWith('WIFI:') && e.payload.endsWith(';;'))).toBe(
      true,
    );
  });

  it('has a text with accented Latin, CJK and an emoji', () => {
    const entry = CORPUS.find((e) => /[é]/.test(e.payload) && /\p{Script=Han}/u.test(e.payload));
    expect(entry).toBeDefined();
    expect(/\p{Extended_Pictographic}/u.test(entry?.payload ?? '')).toBe(true);
  });

  for (const entry of CORPUS) {
    for (const ecc of LEVELS) {
      it(`encodes "${entry.name}" at level ${ecc}`, () => {
        const m = encodeOk(entry.payload, ecc);
        expect(m.payload).toBe(entry.payload);
        expect(m.ecc).toBe(ecc);
      });
    }
  }
});

describe('round trip with an independent decoder', () => {
  for (const entry of CORPUS) {
    for (const ecc of LEVELS) {
      it(
        `decodes "${entry.name}" at level ${ecc} to the same bytes`,
        async () => {
          const m = encodeOk(entry.payload, ecc);
          const decoded = await decodeBytes(m, '#000000', '#ffffff');
          expect(decoded).not.toBeNull();
          expect(Array.from(decoded?.bytes ?? [])).toEqual(
            Array.from(new TextEncoder().encode(entry.payload)),
          );
        },
        TIMEOUT_MS,
      );
    }
  }

  it(
    'decodes a Wi-Fi payload built from content with escaped characters',
    async () => {
      const built = buildPayload({
        type: 'wifi',
        ssid: 'Cafe; Luna, "No. 1"',
        password: String.raw`p:ass"wo,rd\1;`,
        security: 'WPA',
        hidden: true,
      });
      if (!built.ok) throw new Error(`expected a payload, got ${built.error.code}`);
      for (const ecc of LEVELS) {
        const decoded = await decodeBytes(encodeOk(built.value, ecc), '#000000', '#ffffff');
        expect(decoded).not.toBeNull();
        expect(Array.from(decoded?.bytes ?? [])).toEqual(
          Array.from(new TextEncoder().encode(built.value)),
        );
        expect(decoded?.text).toBe(built.value);
      }
    },
    TIMEOUT_MS,
  );
});

describe('decodeRgba', () => {
  it(
    'returns null for an image with no code',
    async () => {
      const width = 120;
      const height = 120;
      const data = new Uint8ClampedArray(width * height * 4).fill(255);
      expect(await decodeRgba({ width, height, data })).toBeNull();
    },
    TIMEOUT_MS,
  );

  it(
    'does not read an inverted raster as the payload',
    async () => {
      const payload = 'https://example.com/relief';
      const m = encodeOk(payload, 'M');
      const decoded = await decodeBytes(m, '#ffffff', '#000000');
      const expected = Array.from(new TextEncoder().encode(payload));
      expect(decoded === null || Array.from(decoded.bytes).join() !== expected.join()).toBe(true);
    },
    TIMEOUT_MS,
  );
});
