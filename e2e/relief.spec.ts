import { expect, type Response, test } from '@playwright/test';
import { encodeQr } from '../src/core/encode';
import { rasterize } from '../src/core/matrix';
import {
  animationFrameCalls,
  canvasBuffer,
  captureTop,
  collectErrors,
  contrastMeasure,
  countAnimationFrames,
  decodedText,
  type MatrixView,
  openRelief,
  openStage,
  QUIET_ZONE,
  RELIEF_TEST_TIMEOUT,
  type Rgba,
  reliefWait,
  requireMatrix,
  STAGE_SETTLED,
  screenshotRgba,
  setText,
  transformImage,
  transformMatrix,
  waitForNoFrames,
  waitSettled,
} from './helpers';
import { waitFinal } from './scanHelpers';

test.describe.configure({ timeout: reliefWait(RELIEF_TEST_TIMEOUT) });

const LINK = 'https://example.com/relief';
const MIN_CONTRAST = 0.4;

function viewOf(payload: string): MatrixView {
  const r = encodeQr(payload, 'M');
  if (!r.ok) throw new Error(r.error.code);
  return { payload, size: r.value.size, modules: Array.from(r.value.modules) };
}

type Handle = {
  store: {
    get(): {
      encoded: { ok: boolean; value: { size: number; modules: Uint8Array; payload: string } };
    };
    set(patch: unknown): void;
  };
  getRenderer(): { captureTop(n: number): ImageData };
};

test.describe('the contrast measure', () => {
  // The measure is what proves orientation in the relief capture, so it is proven here first on
  // an image whose orientation is known.
  const m = viewOf(LINK);
  const upright = rasterize(
    {
      payload: m.payload,
      version: 0,
      ecc: 'M',
      size: m.size,
      modules: Uint8Array.from(m.modules),
      kinds: new Uint8Array(m.size * m.size),
    },
    8,
    '#1F1E1C',
    '#F1EEE8',
  );

  test('is high for the upright image', () => {
    expect(contrastMeasure(upright, m)).toBeGreaterThanOrEqual(MIN_CONTRAST);
  });

  test('is low for the matrix mirrored or transposed against the upright image', () => {
    expect(contrastMeasure(upright, transformMatrix(m, 'mirror'))).toBeLessThan(MIN_CONTRAST);
    expect(contrastMeasure(upright, transformMatrix(m, 'transpose'))).toBeLessThan(MIN_CONTRAST);
  });

  test('is low for a mirrored or transposed image against the matrix', () => {
    expect(contrastMeasure(transformImage(upright, 'mirror'), m)).toBeLessThan(MIN_CONTRAST);
    expect(contrastMeasure(transformImage(upright, 'transpose'), m)).toBeLessThan(MIN_CONTRAST);
  });
});

test.describe('relief on the page', () => {
  test('shows the flat specimen first, then a canvas in place of the svg, without errors', async ({
    page,
  }) => {
    const errors = collectErrors(page);
    await page.addInitScript(() => {
      type Snap = { mode: string | undefined; svg: boolean; canvas: boolean };
      const log: Snap[] = [];
      (window as unknown as { __stageLog: Snap[] }).__stageLog = log;
      const snap = (stage: HTMLElement) =>
        log.push({
          mode: stage.dataset.mode,
          svg: stage.querySelector('svg') !== null,
          canvas: stage.querySelector('canvas') !== null,
        });
      const attach = () => {
        const stage = document.getElementById('stage');
        if (!stage) return false;
        snap(stage);
        new MutationObserver(() => snap(stage)).observe(stage, {
          subtree: true,
          childList: true,
          attributes: true,
        });
        return true;
      };
      if (!attach()) {
        const watcher = new MutationObserver(() => {
          if (attach()) watcher.disconnect();
        });
        watcher.observe(document, { childList: true, subtree: true });
      }
    });
    await openRelief(page);
    const log = await page.evaluate(
      () =>
        (window as unknown as { __stageLog: { mode?: string; svg: boolean; canvas: boolean }[] })
          .__stageLog,
    );
    const firstFlat = log.findIndex((s) => s.mode === 'flat' && s.svg);
    const firstRelief = log.findIndex((s) => s.mode === 'relief');
    expect(firstFlat).toBeGreaterThanOrEqual(0);
    expect(firstRelief).toBeGreaterThan(firstFlat);
    await expect(page.locator('#stage canvas')).toHaveCount(1);
    await expect(page.locator('#stage svg')).toHaveCount(0);
    await expect(page.locator('#stage')).toHaveAttribute('data-settled', 'true');
    expect(errors.console).toEqual([]);
    expect(errors.uncaught).toEqual([]);
  });

  test('keeps three out of the entry script and loads the relief code as one lazy chunk', async ({
    browser,
    baseURL,
  }) => {
    // Each load gets its own context, so neither is answered from the HTTP cache.
    const scripts = async (query: string, ready: string) => {
      const context = await browser.newContext({ baseURL });
      try {
        const page = await context.newPage();
        const found: Response[] = [];
        const collect = (r: Response) => {
          if (r.request().resourceType() === 'script' && r.status() === 200) found.push(r);
        };
        page.on('response', collect);
        await page.goto(`./${query}`);
        await page.locator(ready).waitFor({ timeout: reliefWait(90_000) });
        // The scan check loads its decoder after the stage settles: wait for its verdict, then
        // stop collecting, so every script is known before any body is read.
        await waitFinal(page);
        page.off('response', collect);
        return await Promise.all(
          found.map(async (r) => ({ url: new URL(r.url()).pathname, body: await r.text() })),
        );
      } finally {
        await context.close();
      }
    };
    const flat = await scripts('?render=flat', STAGE_SETTLED);
    const relief = await scripts(
      '?render=relief',
      '#stage[data-mode="relief"][data-settled="true"]',
    );
    const threeCode = /WebGLRenderer|THREE\./;
    expect(flat.length).toBeGreaterThan(0);
    for (const s of flat) expect(threeCode.test(s.body), s.url).toBe(false);
    const entry = relief.filter((s) => flat.some((f) => f.url === s.url));
    for (const s of entry) expect(threeCode.test(s.body), s.url).toBe(false);
    const isDecoder = (url: string) => /\/decoder-[^/]+\.js$/.test(url);
    const lazy = relief.filter((s) => !flat.some((f) => f.url === s.url) && !isDecoder(s.url));
    expect(lazy).toHaveLength(1);
    expect(threeCode.test(lazy[0]?.body ?? '')).toBe(true);
  });
});

test.describe('relief capture', () => {
  test('decodes to the payload and reads upright, not mirrored or transposed', async ({ page }) => {
    await openRelief(page);
    await setText(page, LINK);
    const m = await requireMatrix(page);
    const n = (m.size + 2 * QUIET_ZONE) * 8;
    const img = await captureTop(page, n);
    expect(img.width).toBe(n);
    expect(img.height).toBe(n);
    expect(await decodedText(img)).toBe(LINK);
    expect(contrastMeasure(img, m)).toBeGreaterThanOrEqual(MIN_CONTRAST);
    expect(contrastMeasure(img, transformMatrix(m, 'mirror'))).toBeLessThan(MIN_CONTRAST);
    expect(contrastMeasure(img, transformMatrix(m, 'transpose'))).toBeLessThan(MIN_CONTRAST);
  });

  test('decodes the specimen that was on the stage at the start', async ({ page }) => {
    await openRelief(page);
    const m = await requireMatrix(page);
    const img = await captureTop(page, (m.size + 2 * QUIET_ZONE) * 8);
    expect(await decodedText(img)).toBe(m.payload);
    expect(contrastMeasure(img, m)).toBeGreaterThanOrEqual(MIN_CONTRAST);
  });

  test('does not change the picture on screen', async ({ page }) => {
    await openRelief(page);
    const m = await requireMatrix(page);
    const before = await canvasBuffer(page);
    expect(before).not.toBeNull();
    await captureTop(page, (m.size + 2 * QUIET_ZONE) * 8);
    const large = await page.evaluate(() => {
      const img = (window as unknown as { __relief: Handle }).__relief
        .getRenderer()
        .captureTop(2048);
      return { width: img.width, height: img.height };
    });
    expect(large.width).toBeGreaterThan(0);
    expect(large.width).toBe(large.height);
    expect(await canvasBuffer(page)).toEqual(before);
    await expect(page.locator('#stage')).toHaveAttribute('data-view', 'orbit');
  });

  test('gives settled heights when taken during an assembly', async ({ page }) => {
    await openRelief(page);
    const payload = 'https://example.com/during-assembly';
    const during = await page.evaluate(
      async ({ text }) => {
        const h = (window as unknown as { __relief: Handle }).__relief;
        h.store.set({ content: { type: 'text', text } });
        // Past the 120 ms debounce, so the new code is on its way up.
        await new Promise((resolve) => setTimeout(resolve, 250));
        const e = h.store.get().encoded;
        const size = e.value.size;
        const cells = size + 8;
        const img = h.getRenderer().captureTop(cells * 8);
        return {
          matrix: { payload: e.value.payload, size, modules: Array.from(e.value.modules) },
          image: { width: img.width, height: img.height, data: Array.from(img.data) },
        };
      },
      { text: payload },
    );
    const img: Rgba = {
      width: during.image.width,
      height: during.image.height,
      data: Uint8ClampedArray.from(during.image.data),
    };
    expect(during.matrix.payload).toBe(payload);
    expect(await decodedText(img)).toBe(payload);
    expect(contrastMeasure(img, during.matrix)).toBeGreaterThanOrEqual(MIN_CONTRAST);
  });

  test('follows a content change once settled', async ({ page }) => {
    await openRelief(page);
    await setText(page, 'https://example.com/second');
    const m = await requireMatrix(page);
    const img = await captureTop(page, (m.size + 2 * QUIET_ZONE) * 8);
    expect(await decodedText(img)).toBe('https://example.com/second');
  });
});

test.describe('top view', () => {
  test('toggles with the button and the settled screenshot decodes to the payload', async ({
    page,
  }) => {
    await openRelief(page);
    await setText(page, LINK);
    const stage = page.locator('#stage');
    const button = page.locator('#view-top');
    await button.click();
    await expect(stage).toHaveAttribute('data-view', 'top');
    await expect(button).toHaveAttribute('aria-pressed', 'true');
    await waitSettled(page);
    await expect
      .poll(async () => decodedText(await screenshotRgba(page, stage)), {
        timeout: reliefWait(60_000),
        intervals: [1000],
      })
      .toBe(LINK);
    await button.click();
    await expect(stage).toHaveAttribute('data-view', 'orbit');
    await expect(button).toHaveAttribute('aria-pressed', 'false');
  });

  test('returns to orbit when the stage is dragged', async ({ page }) => {
    await openRelief(page);
    const stage = page.locator('#stage');
    const button = page.locator('#view-top');
    await button.click();
    await expect(stage).toHaveAttribute('data-view', 'top');
    await waitSettled(page);
    const box = await stage.boundingBox();
    if (!box) throw new Error('the stage has no box');
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 80, y + 30, { steps: 10 });
    await page.mouse.up();
    await expect(stage).toHaveAttribute('data-view', 'orbit', { timeout: reliefWait(10_000) });
    await expect(button).toHaveAttribute('aria-pressed', 'false');
  });

  test('is accepted in flat mode without breaking anything', async ({ page }) => {
    const errors = collectErrors(page);
    await openStage(page, '?render=flat');
    const stage = page.locator('#stage');
    const button = page.locator('#view-top');
    await button.click();
    await expect(button).toHaveAttribute('aria-pressed', 'true');
    await expect(stage).toHaveAttribute('data-view', 'top');
    await expect(page.locator('#stage svg')).toHaveCount(1);
    await button.click();
    await expect(stage).toHaveAttribute('data-view', 'orbit');
    expect(errors.console).toEqual([]);
    expect(errors.uncaught).toEqual([]);
  });
});

test.describe('keyboard', () => {
  test('toggles the top view with t and T while the stage has focus', async ({ page }) => {
    await openRelief(page);
    const stage = page.locator('#stage');
    await stage.focus();
    await page.keyboard.press('t');
    await expect(stage).toHaveAttribute('data-view', 'top');
    await expect(page.locator('#view-top')).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('t');
    await expect(stage).toHaveAttribute('data-view', 'orbit');
    await page.keyboard.press('T');
    await expect(stage).toHaveAttribute('data-view', 'top');
    await page.keyboard.press('T');
    await expect(stage).toHaveAttribute('data-view', 'orbit');
  });

  test('requests frames for the arrow keys and then goes idle again', async ({ page }) => {
    await countAnimationFrames(page);
    await openRelief(page);
    await waitForNoFrames(page);
    await page.locator('#stage').focus();
    for (const key of ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']) {
      const before = await animationFrameCalls(page);
      await page.keyboard.press(key);
      await expect
        .poll(() => animationFrameCalls(page), { timeout: reliefWait(10_000) })
        .toBeGreaterThan(before);
      await waitForNoFrames(page);
    }
    await expect(page.locator('#stage')).toHaveAttribute('data-view', 'orbit');
  });

  test('shows a focus ring on the stage when it is reached with the keyboard', async ({ page }) => {
    await openRelief(page);
    let focused = false;
    for (let i = 0; i < 40 && !focused; i++) {
      await page.keyboard.press('Tab');
      focused = await page.evaluate(() => document.activeElement?.id === 'stage');
    }
    expect(focused).toBe(true);
    const ring = await page.locator('#stage').evaluate((el) => {
      const s = getComputedStyle(el);
      return {
        style: s.outlineStyle,
        width: Number.parseFloat(s.outlineWidth),
        shadow: s.boxShadow,
      };
    });
    const visible = (ring.style !== 'none' && ring.width > 0) || ring.shadow !== 'none';
    expect(visible).toBe(true);
  });
});

test.describe('reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });

  test('settles within 300 ms of a content change', async ({ page }) => {
    await openRelief(page);
    await waitFinal(page);
    const ms = await page.evaluate(
      () =>
        new Promise<number>((resolve, reject) => {
          const stage = document.getElementById('stage');
          const h = (window as unknown as { __relief: Handle }).__relief;
          if (!stage) throw new Error('no stage');
          const done = (v: number) => {
            observer.disconnect();
            resolve(v);
          };
          const observer = new MutationObserver(() => {
            if (stage.dataset.settled === 'true') done(performance.now() - start);
          });
          observer.observe(stage, { attributes: true, attributeFilter: ['data-settled'] });
          const start = performance.now();
          h.store.set({ content: { type: 'text', text: 'https://example.com/reduced' } });
          setTimeout(() => {
            observer.disconnect();
            reject(new Error('the stage did not settle'));
          }, 10_000);
        }),
    );
    expect(ms).toBeLessThan(300);
  });

  test('cuts to the top view instantly', async ({ page }) => {
    await openRelief(page);
    await setText(page, LINK);
    const state = await page.evaluate(async () => {
      const stage = document.getElementById('stage');
      (document.getElementById('view-top') as HTMLElement).click();
      await new Promise((resolve) => setTimeout(resolve, 300));
      return { view: stage?.dataset.view, settled: stage?.dataset.settled };
    });
    expect(state).toEqual({ view: 'top', settled: 'true' });
    expect(await decodedText(await screenshotRgba(page, page.locator('#stage')))).toBe(LINK);
  });
});
