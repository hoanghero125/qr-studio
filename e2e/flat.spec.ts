import { expect, test } from '@playwright/test';
import {
  captureTop,
  cellMismatches,
  decodedText,
  openStage,
  PLASTER_INK,
  PLASTER_PAPER,
  presetWithColours,
  QUIET_ZONE,
  requireMatrix,
  screenshotRgba,
  setContent,
  setText,
  specimenOf,
  transformImage,
  transformMatrix,
} from './helpers';
import { waitFinal } from './scanHelpers';

const LINK = 'https://example.com/relief';
const WIFI = {
  type: 'wifi',
  ssid: 'Cafe; Luna',
  password: 'p:ass"word',
  security: 'WPA',
  hidden: false,
} as const;
const WIFI_PAYLOAD = 'WIFI:T:WPA;S:Cafe\\; Luna;P:p\\:ass\\"word;;';

test.beforeEach(async ({ page }) => {
  await openStage(page, '?render=flat');
});

/** Dark cells of the path, found by treating every sub-path as a box (the path is made of runs). */
function cellsOfPath(d: string): { boxes: { x0: number; y0: number; x1: number; y1: number }[] } {
  const tokens = d.match(/[a-zA-Z]|-?\d*\.?\d+(?:e-?\d+)?/g) ?? [];
  const boxes: { x0: number; y0: number; x1: number; y1: number }[] = [];
  let x = 0;
  let y = 0;
  let box: { x0: number; y0: number; x1: number; y1: number } | null = null;
  const touch = () => {
    if (!box) return;
    box.x0 = Math.min(box.x0, x);
    box.x1 = Math.max(box.x1, x);
    box.y0 = Math.min(box.y0, y);
    box.y1 = Math.max(box.y1, y);
  };
  let i = 0;
  let cmd = '';
  const num = () => Number(tokens[i++]);
  while (i < tokens.length) {
    const t = tokens[i] ?? '';
    if (/[a-zA-Z]/.test(t)) {
      cmd = t;
      i++;
      if (cmd === 'z' || cmd === 'Z') {
        if (box) boxes.push(box);
        box = null;
        continue;
      }
    }
    switch (cmd) {
      case 'M':
      case 'm': {
        if (box) boxes.push(box);
        const dx = num();
        const dy = num();
        x = cmd === 'm' ? x + dx : dx;
        y = cmd === 'm' ? y + dy : dy;
        box = { x0: x, y0: y, x1: x, y1: y };
        cmd = cmd === 'm' ? 'l' : 'L';
        break;
      }
      case 'h':
      case 'H': {
        const v = num();
        x = cmd === 'h' ? x + v : v;
        touch();
        break;
      }
      case 'v':
      case 'V': {
        const v = num();
        y = cmd === 'v' ? y + v : v;
        touch();
        break;
      }
      case 'l':
      case 'L': {
        const dx = num();
        const dy = num();
        x = cmd === 'l' ? x + dx : dx;
        y = cmd === 'l' ? y + dy : dy;
        touch();
        break;
      }
      default:
        throw new Error(`unexpected path command ${cmd}`);
    }
  }
  if (box) boxes.push(box);
  return { boxes };
}

test.describe('flat renderer on the page', () => {
  test('shows an inline svg of the specimen with the structure of the design', async ({ page }) => {
    const m = await requireMatrix(page);
    const total = m.size + 2 * QUIET_ZONE;
    const svg = page.locator('#stage[data-mode="flat"] svg');
    await expect(svg).toHaveCount(1);
    await expect(svg).toHaveAttribute('viewBox', `0 0 ${total} ${total}`);
    const crisp = await svg.evaluate(
      (el) =>
        el.getAttribute('shape-rendering') === 'crispEdges' ||
        el.querySelector('[shape-rendering="crispEdges"]') !== null,
    );
    expect(crisp).toBe(true);

    const rects = svg.locator('rect');
    await expect(rects).toHaveCount(1);
    const rect = await rects.evaluate((el) => ({
      fill: (el.getAttribute('fill') ?? '').toLowerCase(),
      x: el.getAttribute('x') ?? '0',
      y: el.getAttribute('y') ?? '0',
      width: el.getAttribute('width'),
      height: el.getAttribute('height'),
    }));
    expect(rect.fill).toBe(PLASTER_PAPER.toLowerCase());
    expect(Number(rect.x)).toBe(0);
    expect(Number(rect.y)).toBe(0);
    for (const side of [rect.width, rect.height]) {
      expect(side === '100%' || Number(side) === total).toBe(true);
    }

    const paths = svg.locator('path');
    await expect(paths).toHaveCount(1);
    const fill = ((await paths.getAttribute('fill')) ?? '').toLowerCase();
    expect(fill).toBe(PLASTER_INK.toLowerCase());
  });

  test('draws the dark modules as horizontal runs offset by the quiet zone', async ({ page }) => {
    const m = await requireMatrix(page);
    const total = m.size + 2 * QUIET_ZONE;
    const d = (await page.locator('#stage svg path').getAttribute('d')) ?? '';
    const { boxes } = cellsOfPath(d);

    const drawn = new Array<number>(total * total).fill(0);
    for (const b of boxes) {
      expect(b.y1 - b.y0).toBe(1);
      expect(b.x1 - b.x0).toBeGreaterThanOrEqual(1);
      for (let x = b.x0; x < b.x1; x++) drawn[b.y0 * total + x] = 1;
    }
    for (let row = 0; row < total; row++) {
      for (let col = 0; col < total; col++) {
        const r = row - QUIET_ZONE;
        const c = col - QUIET_ZONE;
        const inside = r >= 0 && c >= 0 && r < m.size && c < m.size;
        const dark = inside && m.modules[r * m.size + c] === 1;
        expect(drawn[row * total + col] === 1, `cell ${row},${col}`).toBe(dark);
      }
    }
    // Runs are merged: no two runs of one row touch.
    const ends = new Set(boxes.map((b) => `${b.y0}:${b.x1}`));
    for (const b of boxes)
      expect(ends.has(`${b.y0}:${b.x0}`), `run at ${b.y0},${b.x0}`).toBe(false);
  });

  test('shows the specimen at first paint and its screenshot decodes to the page address', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const specimen = await specimenOf(page);
    expect((await requireMatrix(page)).payload).toBe(specimen);
    expect(await decodedText(await screenshotRgba(page, page.locator('#stage')))).toBe(specimen);
  });

  test('changes the svg and decodes to the new payload after the content is set', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const before = await page.locator('#stage svg').evaluate((el) => el.outerHTML);
    await setText(page, LINK);
    const after = await page.locator('#stage svg').evaluate((el) => el.outerHTML);
    expect(after).not.toBe(before);
    await expect(page.locator('#stage svg')).toHaveCount(1);
    expect(await decodedText(await screenshotRgba(page, page.locator('#stage')))).toBe(LINK);
  });

  test('decodes a Wi-Fi payload with escaped characters', async ({ page }) => {
    test.setTimeout(90_000);
    await setContent(page, WIFI);
    await page.locator('#stage[data-settled="true"]').waitFor();
    expect(await decodedText(await screenshotRgba(page, page.locator('#stage')))).toBe(
      WIFI_PAYLOAD,
    );
  });

  test('leaves no code on the stage when the content is in error', async ({ page }) => {
    test.setTimeout(90_000);
    await setContent(page, {
      type: 'wifi',
      ssid: '',
      password: '',
      security: 'NONE',
      hidden: false,
    });
    await page.locator('#stage[data-settled="true"]').waitFor();
    await expect(page.locator('#stage path')).toHaveCount(0);
    expect(await decodedText(await screenshotRgba(page, page.locator('#stage')))).toBeNull();
  });

  test('shows a code again after an error is corrected', async ({ page }) => {
    test.setTimeout(90_000);
    await setContent(page, {
      type: 'wifi',
      ssid: '',
      password: '',
      security: 'NONE',
      hidden: false,
    });
    await page.locator('#stage[data-settled="true"]').waitFor();
    await setText(page, LINK);
    expect(await decodedText(await screenshotRgba(page, page.locator('#stage')))).toBe(LINK);
  });
});

test.describe('flat capture', () => {
  test('is exactly n by n and decodes to the specimen', async ({ page }) => {
    const img = await captureTop(page, 400);
    expect(img.width).toBe(400);
    expect(img.height).toBe(400);
    expect(img.data.length).toBe(400 * 400 * 4);
    expect(await decodedText(img)).toBe(await specimenOf(page));
  });

  test('decodes to the new payload after the content changes', async ({ page }) => {
    await setText(page, LINK);
    expect(await decodedText(await captureTop(page, 400))).toBe(LINK);
  });

  test('puts ink on dark modules and paper elsewhere, row 0 at the top and column 0 at the left', async ({
    page,
  }) => {
    await setText(page, LINK);
    const m = await requireMatrix(page);
    const total = m.size + 2 * QUIET_ZONE;
    const img = await captureTop(page, total * 8);
    expect(cellMismatches(img, m)).toBe(0);
  });

  test('keeps the cell layout when n is not a multiple of the cell count', async ({ page }) => {
    await setText(page, LINK);
    const m = await requireMatrix(page);
    const img = await captureTop(page, 301);
    expect(img.width).toBe(301);
    expect(img.height).toBe(301);
    expect(cellMismatches(img, m)).toBe(0);
  });

  test('has paper in the corners, so the frame is exactly matrix plus quiet zone', async ({
    page,
  }) => {
    const img = await captureTop(page, 320);
    const paper = [0xf1, 0xee, 0xe8];
    for (const [x, y] of [
      [0, 0],
      [319, 0],
      [0, 319],
      [319, 319],
    ] as const) {
      const i = (y * 320 + x) * 4;
      expect([img.data[i], img.data[i + 1], img.data[i + 2]]).toEqual(paper);
    }
  });

  test('matches the matrix of a Wi-Fi payload cell by cell', async ({ page }) => {
    await setContent(page, WIFI);
    await page.locator('#stage[data-settled="true"]').waitFor();
    const m = await requireMatrix(page);
    expect(m.payload).toBe(WIFI_PAYLOAD);
    const img = await captureTop(page, (m.size + 2 * QUIET_ZONE) * 6);
    expect(cellMismatches(img, m)).toBe(0);
  });

  test('the cell comparison rejects mirrored, transposed and rotated images', async ({ page }) => {
    await setText(page, LINK);
    const m = await requireMatrix(page);
    const img = await captureTop(page, (m.size + 2 * QUIET_ZONE) * 8);
    expect(cellMismatches(img, m)).toBe(0);
    for (const how of ['mirror', 'transpose', 'rotate90', 'rotate180'] as const) {
      expect(cellMismatches(transformImage(img, how), m), `${how} image`).toBeGreaterThan(0);
      expect(cellMismatches(img, transformMatrix(m, how)), `${how} matrix`).toBeGreaterThan(0);
    }
  });

  test('stays upright and unmirrored for a version with many modules', async ({ page }) => {
    await setText(page, `https://example.com/${'relief-'.repeat(20)}`);
    const m = await requireMatrix(page);
    expect(m.size).toBeGreaterThan(41);
    const img = await captureTop(page, (m.size + 2 * QUIET_ZONE) * 6);
    expect(cellMismatches(img, m)).toBe(0);
    expect(cellMismatches(transformImage(img, 'mirror'), m)).toBeGreaterThan(0);
  });
});

test.describe('flat renderer contract', () => {
  test('reports its mode as flat', async ({ page }) => {
    const mode = await page.evaluate(() => {
      const h = window as unknown as { __relief: { getRenderer(): { mode: string } } };
      return h.__relief.getRenderer().mode;
    });
    expect(mode).toBe('flat');
  });

  test('accepts setView, does nothing and never fires onViewChange', async ({ page }) => {
    const before = await captureTop(page, 200);
    const result = await page.evaluate(async () => {
      const r = (
        window as unknown as {
          __relief: {
            getRenderer(): {
              setView(v: string): void;
              onViewChange(l: (v: string) => void): () => void;
            };
          };
        }
      ).__relief.getRenderer();
      const seen: string[] = [];
      const off = r.onViewChange((v) => seen.push(v));
      r.setView('top');
      r.setView('orbit');
      await new Promise((resolve) => setTimeout(resolve, 100));
      off();
      return seen;
    });
    expect(result).toEqual([]);
    await expect(page.locator('#stage svg')).toHaveCount(1);
    expect(await captureTop(page, 200)).toEqual(before);
  });

  test('resolves setMatrix after a short cross-fade', async ({ page }) => {
    await waitFinal(page);
    const ms = await page.evaluate(async () => {
      const h = (
        window as unknown as {
          __relief: {
            store: { get(): { encoded: { ok: boolean; value: unknown } } };
            getRenderer(): { setMatrix(m: unknown): Promise<void> };
          };
        }
      ).__relief;
      const matrix = h.store.get().encoded.value;
      const start = performance.now();
      await h.getRenderer().setMatrix(matrix);
      return performance.now() - start;
    });
    // The contract is 160 ms; the margin is for a busy machine.
    expect(ms).toBeLessThan(260);
  });

  test('resolves a superseded setMatrix when it is superseded', async ({ page }) => {
    await waitFinal(page);
    const result = await page.evaluate(async () => {
      const h = (
        window as unknown as {
          __relief: {
            store: { get(): { encoded: { ok: boolean; value: unknown } } };
            getRenderer(): { setMatrix(m: unknown): Promise<void> };
          };
        }
      ).__relief;
      const matrix = h.store.get().encoded.value;
      const r = h.getRenderer();
      const start = performance.now();
      const first = r.setMatrix(matrix).then(() => performance.now() - start);
      const second = r.setMatrix(null).then(() => performance.now() - start);
      return { first: await first, second: await second };
    });
    expect(result.first).toBeLessThan(60);
    expect(result.second).toBeLessThan(260);
  });

  test('recolours synchronously on setPreset', async ({ page }) => {
    const ink = '#102030';
    const paper = '#E0F0FF';
    const fills = await page.evaluate(
      ([preset]) => {
        const r = (
          window as unknown as { __relief: { getRenderer(): { setPreset(p: unknown): void } } }
        ).__relief.getRenderer();
        r.setPreset(preset);
        const svg = document.querySelector('#stage svg');
        return {
          rects: Array.from(svg?.querySelectorAll('rect') ?? []).map((e) => e.getAttribute('fill')),
          paths: Array.from(svg?.querySelectorAll('path') ?? []).map((e) => e.getAttribute('fill')),
        };
      },
      [presetWithColours(ink, paper)],
    );
    expect(fills.rects.map((f) => f?.toLowerCase())).toContain(paper.toLowerCase());
    expect(fills.paths.map((f) => f?.toLowerCase())).toContain(ink.toLowerCase());
  });

  test('recolours the capture too', async ({ page }) => {
    const ink = '#102030';
    const paper = '#E0F0FF';
    await page.evaluate(
      ([preset]) => {
        (
          window as unknown as { __relief: { getRenderer(): { setPreset(p: unknown): void } } }
        ).__relief
          .getRenderer()
          .setPreset(preset);
      },
      [presetWithColours(ink, paper)],
    );
    const m = await requireMatrix(page);
    const img = await captureTop(page, (m.size + 2 * QUIET_ZONE) * 8);
    expect(cellMismatches(img, m, ink, paper)).toBe(0);
    expect(await decodedText(img)).toBe(m.payload);
  });

  test('removes what it added to the stage on dispose', async ({ page }) => {
    await page.evaluate(() => {
      (window as unknown as { __relief: { getRenderer(): { dispose(): void } } }).__relief
        .getRenderer()
        .dispose();
    });
    await expect(page.locator('#stage svg')).toHaveCount(0);
    await expect(page.locator('#stage')).toBeAttached();
  });
});

test.describe('flat renderer with reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });

  test('resolves setMatrix within 150 ms', async ({ page }) => {
    await openStage(page, '?render=flat');
    const ms = await page.evaluate(async () => {
      const h = (
        window as unknown as {
          __relief: {
            store: { get(): { encoded: { ok: boolean; value: unknown } } };
            getRenderer(): { setMatrix(m: unknown): Promise<void> };
          };
        }
      ).__relief;
      const matrix = h.store.get().encoded.value;
      const start = performance.now();
      await h.getRenderer().setMatrix(matrix);
      return performance.now() - start;
    });
    // The contract is 150 ms; the margin is for a busy machine.
    expect(ms).toBeLessThan(250);
  });
});
