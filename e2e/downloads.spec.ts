import { expect, test } from '@playwright/test';
import { encodeQr, type QrMatrix } from '../src/core/encode';
import { cells } from '../src/core/matrix';
import { getPreset } from '../src/presets';
import { CORPUS } from '../test/fixtures/corpus';
import {
  badNormals,
  boundingBox,
  degenerateTriangles,
  expectedTriangleCount,
  expectedVolume,
  headerIsAscii,
  headerText,
  heightGrid,
  parseStl,
  signedVolume,
  topHeights,
  unmatchedEdges,
} from '../test/helpers/stl';
import { forbiddenContent, gridMismatches, parseSvg } from '../test/helpers/svg';
import {
  decodeRgba,
  openRelief,
  openStage,
  RELIEF_TEST_TIMEOUT,
  reliefWait,
  waitSettled,
} from './helpers';
import {
  collectConsole,
  decodePngInPage,
  decodeSvgInPage,
  download,
  forceCapture,
  hasPngSignature,
  pngSize,
  readTrace,
  renderGeneration,
  setContentError,
  setContentRaw,
  setPayload,
  setPayloadAndWait,
  startTrace,
  waitFinal,
  waitGenerationAbove,
} from './scanHelpers';

test.describe.configure({ timeout: reliefWait(RELIEF_TEST_TIMEOUT) });

const LINK = 'https://example.com/relief';
const WIFI = CORPUS.find((e) => e.name === 'wifi')?.payload ?? '';
const HINT = 'Print the blocks darker than the base. Change filament at 2.0 mm.';
const BUTTONS = ['download-png', 'download-svg', 'download-stl'] as const;

/** Size of the printed tablet from the rules of the design, worked out here independently. */
function stlDimensions(m: QrMatrix) {
  const c = cells(m);
  const moduleMm = Math.round(Math.max(1.6, 80 / c) * 100) / 100;
  return {
    moduleMm,
    edgeMm: c * moduleMm,
    triangles: expectedTriangleCount(m),
  };
}

function matrixOf(payload: string, ecc: 'L' | 'M' | 'Q' | 'H' = 'M'): QrMatrix {
  const r = encodeQr(payload, ecc);
  if (!r.ok) throw new Error(r.error.code);
  return r.value;
}

async function disabledStates(page: import('@playwright/test').Page): Promise<boolean[]> {
  return Promise.all(BUTTONS.map((id) => page.locator(`#${id}`).isDisabled()));
}

async function presetColours(page: import('@playwright/test').Page) {
  const id = await page.evaluate(
    () =>
      (
        window as unknown as { __relief: { store: { get(): { presetId: string } } } }
      ).__relief.store.get().presetId,
  );
  const preset = getPreset(id as Parameters<typeof getPreset>[0]);
  return { ink: preset.ink, paper: preset.paper };
}

test.describe('download buttons follow the verdict', () => {
  test('are off while checking and on once the code reads', async ({ page }) => {
    await openStage(page);
    await setPayloadAndWait(page, LINK);
    await startTrace(page);
    const before = await renderGeneration(page);
    await setPayload(page, 'https://example.com/second');
    await waitGenerationAbove(page, before);
    const shown = await waitFinal(page);
    expect(shown.status).toBe('pass');
    expect(await disabledStates(page)).toEqual([false, false, false]);
    const trace = await readTrace(page);
    const checking = trace.filter((s) => s.status === 'checking');
    expect(checking.length).toBeGreaterThan(0);
    for (const s of checking) expect(s.disabled).toEqual([true, true, true]);
  });

  test('are all off when the content is in error', async ({ page }) => {
    await openStage(page);
    await setPayloadAndWait(page, LINK);
    await setContentError(page);
    await expect(page.locator('#scan-status[data-status="idle"]')).toBeVisible();
    expect(await disabledStates(page)).toEqual([true, true, true]);
  });

  test('stay on for a marginal result', async ({ page }) => {
    await openStage(page);
    await setPayloadAndWait(page, LINK);
    await forceCapture(page, 'low-contrast');
    const shown = await setPayloadAndWait(page, 'https://example.com/pale');
    expect(shown.status).toBe('marginal');
    expect(await disabledStates(page)).toEqual([false, false, false]);
  });

  test('are all off after a failure in flat mode', async ({ page }) => {
    await openStage(page);
    await setPayloadAndWait(page, LINK);
    await forceCapture(page, 'blank');
    const shown = await setPayloadAndWait(page, 'https://example.com/blank');
    expect(shown.status).toBe('fail');
    expect(await disabledStates(page)).toEqual([true, true, true]);
  });

  test('keep SVG and STL but not PNG after a failure in relief mode, and those two still download', async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openRelief(page);
    await setPayloadAndWait(page, LINK);
    await forceCapture(page, 'blank');
    const shown = await setPayloadAndWait(page, 'https://example.com/blank');
    expect(shown.status).toBe('fail');
    expect(await disabledStates(page)).toEqual([true, false, false]);
    expect((await download(page, 'download-svg')).name).toBe('relief-qr.svg');
    expect((await download(page, 'download-stl')).name).toBe('relief-qr.stl');
  });
});

test.describe('file names', () => {
  test('are exactly relief-qr.png, relief-qr.svg and relief-qr.stl', async ({ page }) => {
    await openStage(page);
    await setPayloadAndWait(page, LINK);
    expect((await download(page, 'download-png')).name).toBe('relief-qr.png');
    expect((await download(page, 'download-svg')).name).toBe('relief-qr.svg');
    expect((await download(page, 'download-stl')).name).toBe('relief-qr.stl');
  });
});

test.describe('the PNG', () => {
  async function expectPngReads(page: import('@playwright/test').Page, payload: string) {
    const matrix = matrixOf(payload);
    const file = await download(page, 'download-png');
    expect(file.name).toBe('relief-qr.png');
    expect(hasPngSignature(file.bytes)).toBe(true);
    expect(pngSize(file.bytes)).toEqual({ width: 2048, height: 2048 });
    const image = await decodePngInPage(page, file.bytes, cells(matrix) * 8);
    expect(image.naturalWidth).toBe(2048);
    expect(image.naturalHeight).toBe(2048);
    const decoded = await decodeRgba(image);
    expect(decoded).not.toBeNull();
    expect(Array.from(decoded?.bytes ?? [])).toEqual(Array.from(new TextEncoder().encode(payload)));
  }

  test('is 2048 x 2048 and reads as the link, in flat mode', async ({ page }) => {
    await openStage(page);
    await setPayloadAndWait(page, LINK);
    await expectPngReads(page, LINK);
  });

  test('reads as the Wi-Fi payload, in flat mode', async ({ page }) => {
    await openStage(page);
    await setPayloadAndWait(page, WIFI);
    await expectPngReads(page, WIFI);
  });

  test('is 2048 x 2048 and reads as the link, in relief mode', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openRelief(page);
    await setPayloadAndWait(page, LINK);
    await waitSettled(page);
    await expectPngReads(page, LINK);
  });
});

test.describe('the SVG', () => {
  test('is the matrix as the exporter writes it, with no script or external reference', async ({
    page,
  }) => {
    await openStage(page);
    await setPayloadAndWait(page, LINK);
    const matrix = matrixOf(LINK);
    const colours = await presetColours(page);
    const text = await svgText(page);
    const parts = parseSvg(text);
    const c = cells(matrix);
    expect(parts.svgCount).toBe(1);
    expect(parts.root.viewBox).toBe(`0 0 ${c} ${c}`);
    expect(parts.rects).toHaveLength(1);
    expect(parts.rects[0]?.fill).toBe(colours.paper);
    expect(parts.paths).toHaveLength(1);
    expect(parts.paths[0]?.fill).toBe(colours.ink);
    expect(forbiddenContent(text)).toEqual([]);
    expect(gridMismatches(text, matrix)).toBe(0);
  });

  for (const [name, payload] of [
    ['the link', LINK],
    ['the Wi-Fi payload', WIFI],
  ] as const) {
    test(`drawn on a canvas reads as ${name}`, async ({ page }) => {
      await openStage(page);
      await setPayloadAndWait(page, payload);
      const matrix = matrixOf(payload);
      const image = await decodeSvgInPage(page, await svgText(page), cells(matrix) * 8);
      const decoded = await decodeRgba(image);
      expect(decoded).not.toBeNull();
      expect(Array.from(decoded?.bytes ?? [])).toEqual(
        Array.from(new TextEncoder().encode(payload)),
      );
    });
  }
});

async function svgText(page: import('@playwright/test').Page): Promise<string> {
  const file = await download(page, 'download-svg');
  expect(file.name).toBe('relief-qr.svg');
  return new TextDecoder().decode(file.bytes);
}

test.describe('the STL', () => {
  test('is a sound mesh of the page matrix, 3.2 mm tall', async ({ page }) => {
    await openStage(page);
    await setPayloadAndWait(page, LINK);
    const matrix = matrixOf(LINK);
    const info = stlDimensions(matrix);
    const file = await download(page, 'download-stl');
    expect(file.name).toBe('relief-qr.stl');

    const stl = parseStl(file.bytes);
    expect(headerIsAscii(stl)).toBe(true);
    expect(headerText(stl).startsWith('Relief QR, units mm')).toBe(true);
    expect(headerText(stl).toLowerCase().startsWith('solid')).toBe(false);
    expect(stl.declaredCount).toBe(info.triangles);
    expect(stl.declaredCount).toBe(expectedTriangleCount(matrix));
    expect(file.bytes.length).toBe(84 + 50 * stl.declaredCount);
    expect(unmatchedEdges(stl)).toBe(0);
    expect(degenerateTriangles(stl)).toBe(0);
    expect(badNormals(stl)).toBe(0);

    const volume = expectedVolume(matrix, info.moduleMm, 2.0, 1.2);
    expect(Math.abs(signedVolume(stl) - volume) / volume).toBeLessThan(1e-5);

    const { min, max } = boundingBox(stl);
    for (const v of min) expect(Math.abs(v)).toBeLessThan(1e-4);
    expect(Math.abs(max[0] - info.edgeMm)).toBeLessThan(1e-4);
    expect(Math.abs(max[1] - info.edgeMm)).toBeLessThan(1e-4);
    expect(Math.abs(max[2] - 3.2)).toBeLessThan(1e-4);

    const c = cells(matrix);
    const heights = topHeights(stl, c, info.moduleMm);
    const grid = heightGrid(matrix);
    let wrong = 0;
    for (let row = 0; row < c; row++) {
      for (let col = 0; col < c; col++) {
        const expected = grid[row]?.[col] === 1 ? 3.2 : 2.0;
        if (Math.abs((heights[row]?.[col] ?? Number.NaN) - expected) > 1e-4) wrong++;
      }
    }
    expect(wrong).toBe(0);
  });

  test('shows its size next to the button and says when to change filament', async ({ page }) => {
    await openStage(page);
    await setPayloadAndWait(page, LINK);
    const edge = Math.round(stlDimensions(matrixOf(LINK)).edgeMm * 10) / 10;
    const info = page.locator('#downloads #stl-info');
    await expect(info).toHaveText(`${edge} × ${edge} × 3.2 mm`);
    await expect(page.locator('#downloads')).toContainText(HINT);
    expect(await info.textContent()).not.toContain('Print the blocks');
  });

  test('shows 168 x 168 x 3.2 mm for the largest code', async ({ page }) => {
    await openStage(page);
    await setPayload(page, '1'.repeat(2061), 'L');
    await expect(page.locator('#downloads #stl-info')).toHaveText('168 × 168 × 3.2 mm', {
      timeout: reliefWait(60_000),
    });
  });

  test('shows no size when the content is in error', async ({ page }) => {
    await openStage(page);
    await setPayloadAndWait(page, LINK);
    await setContentError(page);
    await expect(page.locator('#downloads #stl-info')).toHaveText('');
  });
});

test.describe('privacy of names and attributes', () => {
  test('keeps a Wi-Fi password out of file names, attributes, storage and the console', async ({
    page,
  }) => {
    const password = 'Zq7-distinct-pw-4821';
    const messages = collectConsole(page);
    await openStage(page);
    const before = await renderGeneration(page);
    await setContentRaw(page, {
      type: 'wifi',
      ssid: 'CafeNet',
      password,
      security: 'WPA',
      hidden: false,
    });
    await waitGenerationAbove(page, before);
    const shown = await waitFinal(page);
    expect(shown.status).toBe('pass');

    const names = [
      (await download(page, 'download-png')).name,
      (await download(page, 'download-svg')).name,
      (await download(page, 'download-stl')).name,
    ];
    expect(names).toEqual(['relief-qr.png', 'relief-qr.svg', 'relief-qr.stl']);
    await page.waitForTimeout(300);

    const hits = await page.evaluate((needle) => {
      const found: string[] = [];
      for (const el of document.querySelectorAll('*')) {
        for (const attr of el.attributes) {
          // The stage's aria-label states what the code encodes, by design; it is not looked at here.
          if (el.id === 'stage' && attr.name === 'aria-label') continue;
          if (attr.value.includes(needle)) found.push(`${el.tagName}[${attr.name}]`);
        }
      }
      for (const store of [localStorage, sessionStorage]) {
        for (let i = 0; i < store.length; i++) {
          const key = store.key(i) ?? '';
          if (key.includes(needle) || (store.getItem(key) ?? '').includes(needle)) {
            found.push(`storage ${key}`);
          }
        }
      }
      return found;
    }, password);
    expect(hits).toEqual([]);
    expect(messages.filter((m) => m.includes(password))).toEqual([]);
  });
});
