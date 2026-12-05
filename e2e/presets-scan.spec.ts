import { expect, type Page, test } from '@playwright/test';
import { PRESETS } from '../src/presets';
import { CORPUS } from '../test/fixtures/corpus';
import {
  captureSideFor,
  captureTop,
  contrastMeasure,
  DESKTOP,
  decodedText,
  openRelief,
  openStage,
  RELIEF_TEST_TIMEOUT,
  reliefWait,
  requireMatrix,
  screenshotRgba,
  typeText,
  waitForNoFrames,
  waitSettled,
} from './helpers';

test.describe.configure({ timeout: reliefWait(RELIEF_TEST_TIMEOUT) });

// Reduced motion makes every assembly an instant cut, which keeps this long run short.
test.use({ reducedMotion: 'reduce', viewport: DESKTOP });

const SHORT_LINK = 'https://example.com/relief';
const FLOOR = 0.4;
const TARGET = 0.55;

async function choose(page: Page, id: string): Promise<void> {
  await page.locator(`#presets [data-preset="${id}"]`).click();
  await expect(page.locator(`#presets [data-preset="${id}"]`)).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await waitSettled(page);
}

async function scanEveryPayload(page: Page, id: string, mode: string): Promise<void> {
  for (const { name, payload } of CORPUS) {
    for (const level of ['L', 'H']) {
      await typeText(page, payload);
      await page.locator(`[data-ecc="${level}"]`).click();
      await waitSettled(page);
      const m = await requireMatrix(page);
      expect(m.payload).toBe(payload.trim());
      const image = await captureTop(page, captureSideFor(m.size));
      expect(await decodedText(image), `${id} ${mode} ${name} at ${level} decodes`).toBe(
        payload.trim(),
      );
      const contrast = contrastMeasure(image, m);
      console.log(`contrast ${id} ${mode} ${name} ${level}: ${contrast.toFixed(3)}`);
      expect(contrast, `${id} ${mode} ${name} at ${level}`).toBeGreaterThanOrEqual(FLOOR);
    }
  }
  // The design's target: the short link at level M.
  await typeText(page, SHORT_LINK);
  await page.locator('[data-ecc="M"]').click();
  await waitSettled(page);
  const m = await requireMatrix(page);
  const image = await captureTop(page, captureSideFor(m.size));
  expect(await decodedText(image)).toBe(SHORT_LINK);
  const contrast = contrastMeasure(image, m);
  console.log(`contrast ${id} ${mode} short link M: ${contrast.toFixed(3)}`);
  if (mode === 'relief') expect(contrast, `${id} short link at M`).toBeGreaterThanOrEqual(TARGET);
  else expect(contrast, `${id} short link at M`).toBeGreaterThanOrEqual(FLOOR);
}

for (const p of PRESETS) {
  test.describe(p.name, () => {
    test('decodes every test payload at L and H with enough contrast in relief mode', async ({
      page,
    }) => {
      await openRelief(page);
      await choose(page, p.id);
      await scanEveryPayload(page, p.id, 'relief');
    });

    test('decodes every test payload at L and H with enough contrast in flat mode', async ({
      page,
    }) => {
      await openStage(page, '?render=flat');
      await choose(page, p.id);
      await scanEveryPayload(page, p.id, 'flat');
    });

    test('decodes from a screenshot of the top view on screen', async ({ page }) => {
      await openRelief(page);
      await choose(page, p.id);
      await typeText(page, SHORT_LINK);
      await waitSettled(page);
      await page.locator('#view-top').click();
      await expect(page.locator('#stage')).toHaveAttribute('data-view', 'top');
      await waitSettled(page);
      await waitForNoFrames(page);
      await expect
        .poll(async () => decodedText(await screenshotRgba(page, page.locator('#stage'))), {
          timeout: reliefWait(60_000),
          intervals: [1000],
        })
        .toBe(SHORT_LINK);
    });
  });
}
