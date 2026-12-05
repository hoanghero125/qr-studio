import { expect, test } from '@playwright/test';
import {
  allowSoftwareWebGl,
  blockWebGl,
  collectErrors,
  decodedText,
  openRelief,
  openStage,
  RELIEF_TEST_TIMEOUT,
  reliefWait,
  screenshotRgba,
  specimenOf,
  waitSettled,
} from './helpers';

test.describe.configure({ timeout: reliefWait(RELIEF_TEST_TIMEOUT) });

async function expectSpecimenDecodes(page: import('@playwright/test').Page): Promise<void> {
  expect(await decodedText(await screenshotRgba(page, page.locator('#stage')))).toBe(
    await specimenOf(page),
  );
}

test.describe('no WebGL', () => {
  test('lands in flat mode without errors, shows the specimen and hides the flat toggle', async ({
    page,
  }) => {
    const errors = collectErrors(page);
    await blockWebGl(page);
    await page.goto('./');
    await waitSettled(page);
    await page.waitForLoadState('networkidle');
    await expect(page.locator('#stage')).toHaveAttribute('data-mode', 'flat');
    await expect(page.locator('#view-flat')).toBeHidden();
    await expectSpecimenDecodes(page);
    expect(errors.console).toEqual([]);
    expect(errors.uncaught).toEqual([]);
  });

  test('stays flat without an uncaught error when relief is requested', async ({ page }) => {
    const errors = collectErrors(page);
    await blockWebGl(page);
    await page.goto('./?render=relief');
    await waitSettled(page);
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(1500);
    await expect(page.locator('#stage')).toHaveAttribute('data-mode', 'flat');
    await expect(page.locator('#stage svg')).toHaveCount(1);
    await expectSpecimenDecodes(page);
    expect(errors.uncaught).toEqual([]);
  });
});

test.describe('lost WebGL context', () => {
  test('falls back to flat without a reload when the context is not restored', async ({ page }) => {
    await openRelief(page);
    await page.evaluate(() => {
      (window as unknown as { __marker: number }).__marker = 7;
      const canvas = document.querySelector('#stage canvas') as HTMLCanvasElement;
      const gl = canvas.getContext('webgl2') as WebGL2RenderingContext;
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    });
    // The context may be restored for up to 2 s before the page gives up.
    await expect(page.locator('#stage[data-mode="flat"]')).toBeVisible({ timeout: 8000 });
    await waitSettled(page);
    expect(await page.evaluate(() => (window as unknown as { __marker?: number }).__marker)).toBe(
      7,
    );
    await expect(page.locator('#stage svg')).toHaveCount(1);
    await expect(page.locator('#stage canvas')).toHaveCount(0);
    await expectSpecimenDecodes(page);
  });

  test('stays in relief when the context is restored in time', async ({ page }) => {
    await openRelief(page);
    await page.evaluate(() => {
      const canvas = document.querySelector('#stage canvas') as HTMLCanvasElement;
      const gl = canvas.getContext('webgl2') as WebGL2RenderingContext;
      const lose = gl.getExtension('WEBGL_lose_context');
      lose?.loseContext();
      setTimeout(() => lose?.restoreContext(), 300);
    });
    await page.waitForTimeout(4000);
    await expect(page.locator('#stage')).toHaveAttribute('data-mode', 'relief');
    await expect(page.locator('#stage canvas')).toHaveCount(1);
  });
});

test.describe('flat toggle', () => {
  test.beforeEach(async ({ page }) => {
    // Without an override the page asks for a context that fails on software rendering; here the
    // machine is taken to be capable.
    await allowSoftwareWebGl(page);
  });

  test('chooses relief by itself when WebGL2 works and nothing is stored', async ({ page }) => {
    await page.goto('./');
    await page
      .locator('#stage[data-mode="relief"][data-settled="true"]')
      .waitFor({ timeout: reliefWait(90_000) });
    await expect(page.locator('#view-flat')).toBeVisible();
    await expect(page.locator('#view-flat')).toHaveAttribute('aria-pressed', 'false');
  });

  test('switches between relief and flat without a reload and stores the choice', async ({
    page,
  }) => {
    await openRelief(page, '');
    await page.evaluate(() => {
      (window as unknown as { __marker: number }).__marker = 9;
    });
    const toggle = page.locator('#view-flat');
    await expect(toggle).toBeVisible();

    await toggle.click();
    await expect(page.locator('#stage[data-mode="flat"]')).toBeVisible();
    await waitSettled(page);
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#stage svg')).toHaveCount(1);
    await expect(page.locator('#stage canvas')).toHaveCount(0);
    expect(await page.evaluate(() => localStorage.getItem('relief.mode'))).toBe('flat');
    await expectSpecimenDecodes(page);

    await toggle.click();
    await page
      .locator('#stage[data-mode="relief"][data-settled="true"]')
      .waitFor({ timeout: reliefWait(90_000) });
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await expect(page.locator('#stage canvas')).toHaveCount(1);
    expect(await page.evaluate(() => localStorage.getItem('relief.mode'))).toBe('relief');
    expect(await page.evaluate(() => (window as unknown as { __marker?: number }).__marker)).toBe(
      9,
    );
  });

  test('respects the stored choice on the next load', async ({ page }) => {
    await openRelief(page, '');
    await page.locator('#view-flat').click();
    await waitSettled(page);
    await expect(page.locator('#stage[data-mode="flat"]')).toBeVisible();

    await page.goto('./');
    await waitSettled(page);
    await expect(page.locator('#stage')).toHaveAttribute('data-mode', 'flat');
    await expect(page.locator('#view-flat')).toHaveAttribute('aria-pressed', 'true');

    await page.locator('#view-flat').click();
    await page
      .locator('#stage[data-mode="relief"][data-settled="true"]')
      .waitFor({ timeout: reliefWait(90_000) });
    await page.goto('./');
    await page
      .locator('#stage[data-mode="relief"][data-settled="true"]')
      .waitFor({ timeout: reliefWait(90_000) });
  });

  test('lets the query override the stored choice in both directions', async ({ page }) => {
    await openRelief(page, '');
    await page.locator('#view-flat').click();
    await waitSettled(page);
    await expect(page.locator('#stage[data-mode="flat"]')).toBeVisible();

    await page.goto('./?render=relief');
    await page
      .locator('#stage[data-mode="relief"][data-settled="true"]')
      .waitFor({ timeout: reliefWait(90_000) });

    await page.evaluate(() => localStorage.setItem('relief.mode', 'relief'));
    await page.goto('./?render=flat');
    await waitSettled(page);
    await expect(page.locator('#stage')).toHaveAttribute('data-mode', 'flat');
  });
});

test('flat mode works with WebGL blocked', async ({ page }) => {
  await blockWebGl(page);
  await openStage(page, '?render=flat');
  await expectSpecimenDecodes(page);
});
