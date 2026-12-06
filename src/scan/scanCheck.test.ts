import { describe, expect, it, vi } from 'vitest';
import { CORPUS } from '../../test/fixtures/corpus';
import { decodeRgba } from '../../test/helpers/decodeRgba';
import {
  asImageData,
  boxDownscale,
  type Raster,
  sampleMatrix,
  solid,
} from '../../test/helpers/image';
import { type Ecc, encodeQr, type QrMatrix } from '../core/encode';
import { cells } from '../core/matrix';
import { measureContrast } from './contrast';
import {
  CHECK_PX_PER_CELL,
  checkScan,
  checkSizePx,
  MIN_CONTRAST,
  type ScanResult,
  STRESS_PX_PER_CELL,
  scanVerdict,
  stressSizePx,
} from './scanCheck';

const INK = '#1F1E1C';
const PAPER = '#F1EEE8';
const TIMEOUT_MS = 60_000;

function matrixOf(payload: string, ecc: Ecc = 'M'): QrMatrix {
  const r = encodeQr(payload, ecc);
  if (!r.ok) throw new Error(r.error.code);
  return r.value;
}

const bytesOf = (text: string) => new TextEncoder().encode(text);

type Decode = (img: ImageData) => Promise<{ bytes: Uint8Array; text: string } | null>;
const nodeDecode: Decode = (img) => decodeRgba(img as unknown as Raster);
const nodeDownscale = (img: ImageData, sizePx: number) =>
  asImageData(boxDownscale(img as unknown as Raster, sizePx));

/** What a renderer's captureTop does: the matrix as a square picture of the asked size. */
function captureOf(m: QrMatrix, ink = INK, paper = PAPER) {
  return vi.fn((sizePx: number) => asImageData(sampleMatrix(m, sizePx, ink, paper)));
}

describe('constants', () => {
  it('are 8 px and 4 px per cell and a minimum contrast of 0.40', () => {
    expect(CHECK_PX_PER_CELL).toBe(8);
    expect(STRESS_PX_PER_CELL).toBe(4);
    expect(MIN_CONTRAST).toBe(0.4);
  });
});

describe('scanVerdict', () => {
  it('passes when both sizes match and the contrast is high', () => {
    expect(scanVerdict(true, true, 0.9)).toBe('pass');
  });

  it('passes at a contrast of exactly 0.40', () => {
    expect(scanVerdict(true, true, 0.4)).toBe('pass');
  });

  it('is marginal just below 0.40', () => {
    expect(scanVerdict(true, true, 0.3999)).toBe('marginal');
  });

  it('is marginal when the stress image does not match', () => {
    expect(scanVerdict(true, false, 0.9)).toBe('marginal');
  });

  it('is marginal when the stress image does not match and the contrast is low', () => {
    expect(scanVerdict(true, false, 0.1)).toBe('marginal');
  });

  it('fails when the full-size image does not match, whatever the rest', () => {
    for (const stress of [true, false]) {
      for (const contrast of [0, 0.4, 1]) {
        expect(scanVerdict(false, stress, contrast), `${stress} ${contrast}`).toBe('fail');
      }
    }
  });
});

describe('sizes', () => {
  it('is at least 384 px for the check, however small the code', () => {
    const m = matrixOf('HELLO'); // 29 cells, 232 px at 8 px per cell
    expect(cells(m)).toBe(29);
    expect(checkSizePx(m)).toBe(384);
  });

  it('uses exactly cells * 8 once that is above 384', () => {
    const m = matrixOf('1'.repeat(2061), 'L'); // version 20, 105 cells
    expect(cells(m)).toBe(105);
    expect(checkSizePx(m)).toBe(840);
  });

  it('uses 4 px per cell for the stress image, with no minimum', () => {
    expect(stressSizePx(matrixOf('HELLO'))).toBe(29 * 4);
    expect(stressSizePx(matrixOf('1'.repeat(2061), 'L'))).toBe(105 * 4);
  });
});

describe('checkScan', () => {
  it('captures once, at the check size', async () => {
    const m = matrixOf('https://example.com/relief');
    const capture = captureOf(m);
    await checkScan(capture, m, { decode: nodeDecode, downscale: nodeDownscale });
    expect(capture).toHaveBeenCalledTimes(1);
    expect(capture).toHaveBeenCalledWith(checkSizePx(m));
  });

  it('decodes the full-size picture, then the same picture reduced to the stress size', async () => {
    const m = matrixOf('https://example.com/relief');
    const capture = captureOf(m);
    const decode = vi.fn<Decode>(async () => ({ bytes: bytesOf(m.payload), text: m.payload }));
    const downscale = vi.fn((img: ImageData, sizePx: number) => nodeDownscale(img, sizePx));
    await checkScan(capture, m, { decode, downscale });
    const captured = capture.mock.results[0]?.value as ImageData;
    expect(downscale).toHaveBeenCalledTimes(1);
    expect(downscale.mock.calls[0]?.[0]).toBe(captured);
    expect(downscale.mock.calls[0]?.[1]).toBe(stressSizePx(m));
    expect(decode.mock.calls.map(([img]) => img.width)).toEqual([checkSizePx(m), stressSizePx(m)]);
    expect(decode.mock.calls[0]?.[0]).toBe(captured);
  });

  it('reports the contrast of the full-size picture and a non-negative elapsed time', async () => {
    const m = matrixOf('https://example.com/relief');
    const capture = captureOf(m);
    const result = await checkScan(capture, m, { decode: nodeDecode, downscale: nodeDownscale });
    const captured = capture.mock.results[0]?.value as ImageData;
    expect(result.contrast).toBeCloseTo(measureContrast(captured, m), 9);
    expect(result.elapsedMs).toBeGreaterThanOrEqual(0);
  });

  describe('with the real decoder', () => {
    for (const ecc of ['L', 'H'] as const) {
      for (const entry of CORPUS) {
        it(
          `passes for clean Plaster colours: ${entry.name} at level ${ecc}`,
          async () => {
            const m = matrixOf(entry.payload, ecc);
            const result = await checkScan(captureOf(m), m, {
              decode: nodeDecode,
              downscale: nodeDownscale,
            });
            expect(result.verdict).toBe('pass');
            expect(result.fullSize).toBe(true);
            expect(result.stress).toBe(true);
            expect(result.decodedText).toBe(entry.payload);
            expect(result.contrast).toBeGreaterThanOrEqual(MIN_CONTRAST);
          },
          TIMEOUT_MS,
        );
      }
    }

    it(
      'is marginal when the ink is too close to the paper but the code still decodes',
      async () => {
        const m = matrixOf('https://example.com/relief');
        const capture = captureOf(m, '#888888', '#DDDDDD');
        // precondition: the picture itself reads
        const picture = capture(checkSizePx(m)) as unknown as Raster;
        expect((await decodeRgba(picture))?.text).toBe(m.payload);

        const result = await checkScan(capture, m, {
          decode: nodeDecode,
          downscale: nodeDownscale,
        });
        expect(result.fullSize).toBe(true);
        expect(result.contrast).toBeLessThan(MIN_CONTRAST);
        expect(result.verdict).toBe('marginal');
      },
      TIMEOUT_MS,
    );

    it(
      'fails for a blank capture, with no decoded text',
      async () => {
        const m = matrixOf('https://example.com/relief');
        const result = await checkScan((n) => asImageData(solid(n, [255, 255, 255])), m, {
          decode: nodeDecode,
          downscale: nodeDownscale,
        });
        expect(result.verdict).toBe('fail');
        expect(result.fullSize).toBe(false);
        expect(result.decodedText).toBeNull();
      },
      TIMEOUT_MS,
    );

    it(
      'passes for the non-ASCII payload, compared by bytes',
      async () => {
        const entry = CORPUS.find((e) => e.name === 'non-ASCII text');
        if (!entry) throw new Error('corpus entry missing');
        const m = matrixOf(entry.payload);
        const result = await checkScan(captureOf(m), m, {
          decode: nodeDecode,
          downscale: nodeDownscale,
        });
        expect(result.verdict).toBe('pass');
      },
      TIMEOUT_MS,
    );
  });

  describe('with a fake decoder', () => {
    const m = matrixOf('https://example.com/relief');

    it(
      'is marginal when the stress image is destroyed by the reduction',
      async () => {
        const result = await checkScan(captureOf(m), m, {
          decode: nodeDecode,
          downscale: (_img, sizePx) => asImageData(solid(sizePx, [255, 255, 255])),
        });
        expect(result.fullSize).toBe(true);
        expect(result.stress).toBe(false);
        expect(result.verdict).toBe('marginal');
      },
      TIMEOUT_MS,
    );

    it('fails when the decoder returns the right text but other bytes', async () => {
      const decode: Decode = async () => ({ bytes: bytesOf(`${m.payload}!`), text: m.payload });
      const result: ScanResult = await checkScan(captureOf(m), m, {
        decode,
        downscale: nodeDownscale,
      });
      expect(result.fullSize).toBe(false);
      expect(result.verdict).toBe('fail');
    });

    it('passes when the bytes match even if the text differs', async () => {
      const decode: Decode = async () => ({ bytes: bytesOf(m.payload), text: 'other' });
      const result = await checkScan(captureOf(m), m, { decode, downscale: nodeDownscale });
      expect(result.verdict).toBe('pass');
      expect(result.decodedText).toBe('other');
    });

    it('fails when the decoder finds nothing', async () => {
      const decode: Decode = async () => null;
      const result = await checkScan(captureOf(m), m, { decode, downscale: nodeDownscale });
      expect(result.verdict).toBe('fail');
      expect(result.decodedText).toBeNull();
    });

    it('is marginal when everything decodes but the contrast is below the minimum', async () => {
      const decode: Decode = async () => ({ bytes: bytesOf(m.payload), text: m.payload });
      const result = await checkScan(captureOf(m, '#888888', '#DDDDDD'), m, {
        decode,
        downscale: nodeDownscale,
      });
      expect(result.verdict).toBe('marginal');
      expect(result.fullSize).toBe(true);
      expect(result.stress).toBe(true);
    });
  });
});
