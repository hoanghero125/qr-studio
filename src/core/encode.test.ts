import { describe, expect, it } from 'vitest';
import { DEFAULT_ECC, type Ecc, encodeQr, MAX_VERSION, type QrMatrix, QUIET_ZONE } from './encode';

const LEVELS: readonly Ecc[] = ['L', 'M', 'Q', 'H'];

function encodeOk(payload: string, ecc: Ecc): QrMatrix {
  const r = encodeQr(payload, ecc);
  if (!r.ok) throw new Error(`expected a matrix, got ${r.error.code}`);
  return r.value;
}

function errorCodeOf(payload: string, ecc: Ecc): string {
  const r = encodeQr(payload, ecc);
  if (r.ok) throw new Error(`expected an error, got version ${r.value.version}`);
  expect(typeof r.error.message).toBe('string');
  expect(r.error.message.length).toBeGreaterThan(0);
  return r.error.code;
}

function at(m: QrMatrix, row: number, col: number): number {
  const v = m.modules[row * m.size + col];
  if (v === undefined) throw new Error(`no module at ${row},${col}`);
  return v;
}

function kindAt(m: QrMatrix, row: number, col: number): number {
  const v = m.kinds[row * m.size + col];
  if (v === undefined) throw new Error(`no kind at ${row},${col}`);
  return v;
}

// Format information bits 14..0 around the top-left finder, as [col, row] per bit index.
function formatBitPositions(): Array<[number, number]> {
  const pos: Array<[number, number]> = [];
  for (let i = 0; i <= 5; i++) pos[i] = [8, i];
  pos[6] = [8, 7];
  pos[7] = [8, 8];
  pos[8] = [7, 8];
  for (let i = 9; i <= 14; i++) pos[i] = [14 - i, 8];
  return pos;
}

function readLevelBits(m: QrMatrix): number {
  let value = 0;
  formatBitPositions().forEach(([col, row], i) => {
    value |= at(m, row, col) << i;
  });
  return ((value ^ 0x5412) >> 13) & 0b11;
}

describe('constants', () => {
  it('exports the default level, the version cap and the quiet zone', () => {
    expect(DEFAULT_ECC).toBe('M');
    expect(MAX_VERSION).toBe(20);
    expect(QUIET_ZONE).toBe(4);
  });
});

describe('encodeQr: result shape', () => {
  for (const ecc of LEVELS) {
    it(`returns a consistent matrix at level ${ecc}`, () => {
      const payload = 'https://example.com/shape';
      const m = encodeOk(payload, ecc);
      expect(m.payload).toBe(payload);
      expect(m.ecc).toBe(ecc);
      expect(Number.isInteger(m.version)).toBe(true);
      expect(m.version).toBeGreaterThanOrEqual(1);
      expect(m.version).toBeLessThanOrEqual(20);
      expect(m.size).toBe(17 + 4 * m.version);
      expect(m.modules).toBeInstanceOf(Uint8Array);
      expect(m.kinds).toBeInstanceOf(Uint8Array);
      expect(m.modules.length).toBe(m.size * m.size);
      expect(m.kinds.length).toBe(m.size * m.size);
      expect(m.modules.every((v) => v === 0 || v === 1)).toBe(true);
      expect(m.kinds.every((v) => v >= 0 && v <= 3)).toBe(true);
    });
  }
});

describe('encodeQr: smallest version', () => {
  for (const ecc of LEVELS) {
    it(`uses version 1 (size 21) for a single character at level ${ecc}`, () => {
      const m = encodeOk('a', ecc);
      expect(m.version).toBe(1);
      expect(m.size).toBe(21);
    });
  }

  it('uses version 2 for a 19-byte link at levels L, M and Q', () => {
    for (const ecc of ['L', 'M', 'Q'] as const) {
      expect(encodeOk('https://example.com', ecc).version).toBe(2);
    }
  });

  it('uses version 3 for the same link at level H', () => {
    expect(encodeOk('https://example.com', 'H').version).toBe(3);
  });

  it('fits 17 lower-case letters in version 1 at level L', () => {
    expect(encodeOk('a'.repeat(17), 'L').version).toBe(1);
  });

  it('needs version 2 for 18 lower-case letters at level L', () => {
    expect(encodeOk('a'.repeat(18), 'L').version).toBe(2);
  });
});

describe('encodeQr: error correction level', () => {
  const expectedBits: Record<Ecc, number> = { L: 0b01, M: 0b00, Q: 0b11, H: 0b10 };

  for (const ecc of LEVELS) {
    it(`keeps level ${ecc} and writes it into the format information`, () => {
      for (const payload of ['a', 'https://example.com', 'b'.repeat(40)]) {
        const m = encodeOk(payload, ecc);
        expect(m.ecc).toBe(ecc);
        expect(readLevelBits(m)).toBe(expectedBits[ecc]);
      }
    });
  }
});

describe('encodeQr: version cap', () => {
  const capacity: Record<Ecc, number> = { L: 858, M: 666, Q: 482, H: 382 };

  for (const ecc of LEVELS) {
    it(`fits exactly ${capacity[ecc]} bytes at level ${ecc} in version 20`, () => {
      const m = encodeOk('a'.repeat(capacity[ecc]), ecc);
      expect(m.version).toBe(20);
      expect(m.size).toBe(97);
    });

    it(`returns TOO_LONG for ${capacity[ecc] + 1} bytes at level ${ecc}`, () => {
      expect(errorCodeOf('a'.repeat(capacity[ecc] + 1), ecc)).toBe('TOO_LONG');
    });
  }

  for (const [name, ch, max] of [
    ['numeric', '1', 2061],
    ['upper-case alphanumeric', 'A', 1249],
  ] as const) {
    it(`fits ${max} ${name} characters at level L in version 20`, () => {
      const m = encodeOk(ch.repeat(max), 'L');
      expect(m.version).toBe(20);
      expect(m.size).toBe(97);
    });

    it(`returns TOO_LONG for ${max + 1} ${name} characters at level L`, () => {
      expect(() => encodeQr(ch.repeat(max + 1), 'L')).not.toThrow();
      expect(errorCodeOf(ch.repeat(max + 1), 'L')).toBe('TOO_LONG');
    });
  }

  it('returns TOO_LONG as a value instead of throwing', () => {
    expect(() => encodeQr('a'.repeat(5000), 'L')).not.toThrow();
  });
});

describe('encodeQr: input handling', () => {
  it('returns EMPTY for an empty payload', () => {
    for (const ecc of LEVELS) expect(errorCodeOf('', ecc)).toBe('EMPTY');
  });

  it('encodes non-ASCII text as UTF-8', () => {
    const payload = 'é'.repeat(9);
    expect(new TextEncoder().encode(payload).length).toBe(18);
    const m = encodeOk(payload, 'L');
    expect(m.payload).toBe(payload);
    expect(m.version).toBe(2);
  });

  it('encodes CJK text and emoji', () => {
    expect(encodeOk('日本語🎉', 'M').payload).toBe('日本語🎉');
  });

  it('is deterministic', () => {
    for (const ecc of LEVELS) {
      const a = encodeOk('https://example.com/same', ecc);
      const b = encodeOk('https://example.com/same', ecc);
      expect(Array.from(a.modules)).toEqual(Array.from(b.modules));
      expect(Array.from(a.kinds)).toEqual(Array.from(b.kinds));
    }
  });
});

describe('encodeQr: structure', () => {
  const finder = (r: number, c: number) => {
    const ring = Math.max(Math.abs(r - 3), Math.abs(c - 3));
    return ring === 2 ? 0 : 1; // dark ring at 3, light ring at 2, dark core within 1
  };

  function expectFinder(m: QrMatrix, top: number, left: number) {
    for (let r = 0; r < 7; r++) {
      for (let c = 0; c < 7; c++) {
        expect(at(m, top + r, left + c), `finder module ${top + r},${left + c}`).toBe(finder(r, c));
        expect(kindAt(m, top + r, left + c)).toBe(1);
      }
    }
  }

  for (const payload of ['a', 'https://example.com', 'c'.repeat(200)]) {
    it(`has no quiet zone and three finder patterns (${payload.length} bytes)`, () => {
      const m = encodeOk(payload, 'M');
      expectFinder(m, 0, 0);
      expectFinder(m, 0, m.size - 7);
      expectFinder(m, m.size - 7, 0);
    });

    it(`has alternating timing cells between the finders (${payload.length} bytes)`, () => {
      const m = encodeOk(payload, 'M');
      for (let i = 8; i <= m.size - 9; i++) {
        const expected = i % 2 === 0 ? 1 : 0;
        expect(at(m, 6, i), `row 6, col ${i}`).toBe(expected);
        expect(at(m, i, 6), `row ${i}, col 6`).toBe(expected);
        if (m.version < 7) {
          expect(kindAt(m, 6, i)).toBe(2);
          expect(kindAt(m, i, 6)).toBe(2);
        } else {
          // from version 7 an alignment pattern may sit on the timing line
          expect([2, 3]).toContain(kindAt(m, 6, i));
          expect([2, 3]).toContain(kindAt(m, i, 6));
        }
      }
    });
  }

  it('covers both a version below 7 and a version of 7 or more in the timing checks', () => {
    expect(encodeOk('a', 'M').version).toBeLessThan(7);
    expect(encodeOk('c'.repeat(200), 'M').version).toBeGreaterThanOrEqual(7);
  });

  it('keeps timing cells outside alignment patterns at kind 2 and cells inside at kind 3 (version 7)', () => {
    const m = encodeOk('e'.repeat(115), 'M');
    expect(m.version).toBe(7);
    // the alignment pattern centred at (6, 22) covers cols 20..24 of row 6, and the mirror in col 6
    expect(kindAt(m, 6, 22)).toBe(3);
    expect(kindAt(m, 22, 6)).toBe(3);
    expect(kindAt(m, 6, 10)).toBe(2);
    expect(kindAt(m, 10, 6)).toBe(2);
    expect(kindAt(m, 6, 18)).toBe(2);
    expect(kindAt(m, 18, 6)).toBe(2);
  });

  it('has a 5x5 alignment pattern from version 2, centred 6 cells in from the corner', () => {
    for (const payload of ['https://example.com', 'd'.repeat(100), 'd'.repeat(500)]) {
      const m = encodeOk(payload, 'M');
      expect(m.version).toBeGreaterThanOrEqual(2);
      const cr = m.size - 7;
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const ring = Math.max(Math.abs(dr), Math.abs(dc));
          expect(at(m, cr + dr, cr + dc), `alignment ${dr},${dc}`).toBe(ring === 1 ? 0 : 1);
          expect(kindAt(m, cr + dr, cr + dc)).toBe(3);
        }
      }
    }
  });

  it('marks format-information cells as kind 3', () => {
    const m = encodeOk('https://example.com', 'M');
    expect(kindAt(m, 8, 0)).toBe(3);
    expect(kindAt(m, 0, 8)).toBe(3);
  });

  it('has data cells of kind 0', () => {
    const m = encodeOk('https://example.com', 'M');
    const data = m.kinds.filter((k) => k === 0).length;
    expect(data).toBeGreaterThan(0);
    expect(kindAt(m, m.size - 1, m.size - 1)).toBe(0);
  });
});

describe('encodeQr: malformed and oversized text', () => {
  const lone = ['ab\ud83d', 'a\udc00b', '\ud800'];

  for (const payload of lone) {
    for (const ecc of LEVELS) {
      it(`returns INVALID_TEXT for a lone surrogate (${JSON.stringify(payload)}) at level ${ecc}`, () => {
        expect(() => encodeQr(payload, ecc)).not.toThrow();
        expect(errorCodeOf(payload, ecc)).toBe('INVALID_TEXT');
      });
    }
  }

  it('still encodes a well-formed surrogate pair', () => {
    for (const ecc of LEVELS) expect(encodeOk('ab\u{1f389}', ecc).payload).toBe('ab\u{1f389}');
  });

  for (const [name, ch] of [
    ['ASCII', 'a'],
    ['multi-byte', '€'],
  ] as const) {
    it(`returns TOO_LONG quickly for ten million ${name} characters`, () => {
      const payload = ch.repeat(10_000_000);
      const start = performance.now();
      const r = encodeQr(payload, 'L');
      const elapsed = performance.now() - start;
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error.code).toBe('TOO_LONG');
      expect(elapsed).toBeLessThan(1000);
    });
  }
});
