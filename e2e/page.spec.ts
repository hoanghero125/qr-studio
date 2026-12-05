import { expect, type Page, test } from '@playwright/test';
import { openStage, setContent, setText, specimenOf } from './helpers';

const CSP =
  "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'none'";

type Handle = {
  store: { get(): Record<string, unknown>; set(patch: Record<string, unknown>): void };
  getRenderer(): { mode: string };
};

test.describe('mount points in the static markup', () => {
  // Scripts are off so that only what the HTML itself contains is seen.
  test.use({ javaScriptEnabled: false });

  test('has the stage, the panel and the two content type buttons', async ({ page }) => {
    await page.goto('./');
    await expect(page.locator('#stage')).toHaveCount(1);
    await expect(page.locator('#panel')).toHaveCount(1);
    for (const type of ['text', 'wifi']) {
      const button = page.locator(`[data-content-type="${type}"]`);
      await expect(button).toHaveCount(1);
      expect(await button.evaluate((el) => el.tagName)).toBe('BUTTON');
      expect(['true', 'false']).toContain(await button.getAttribute('aria-pressed'));
    }
  });

  test('has the text field and the Wi-Fi fields', async ({ page }) => {
    await page.goto('./');
    expect(await page.locator('#content-text').evaluate((el) => el.tagName)).toBe('TEXTAREA');
    await expect(page.locator('#wifi-ssid')).toHaveCount(1);
    await expect(page.locator('#wifi-password')).toHaveCount(1);
    await expect(page.locator('#wifi-security')).toHaveCount(1);
    await expect(page.locator('#wifi-hidden')).toHaveCount(1);
  });

  test('has the four error correction buttons with M pressed', async ({ page }) => {
    await page.goto('./');
    for (const level of ['L', 'M', 'Q', 'H']) {
      const button = page.locator(`[data-ecc="${level}"]`);
      await expect(button).toHaveCount(1);
      expect(await button.evaluate((el) => el.tagName)).toBe('BUTTON');
      await expect(button).toHaveAttribute('aria-pressed', level === 'M' ? 'true' : 'false');
    }
  });

  test('has an empty preset container and the view toggles inside their wrapper', async ({
    page,
  }) => {
    await page.goto('./');
    await expect(page.locator('#presets')).toHaveCount(1);
    await expect(page.locator('#presets > *')).toHaveCount(0);
    await expect(page.locator('#views #view-top')).toHaveCount(1);
    await expect(page.locator('#views #view-flat')).toHaveCount(1);
    await expect(page.locator('#view-top')).toHaveAttribute('aria-pressed', /^(true|false)$/);
    await expect(page.locator('#view-flat')).toHaveAttribute('aria-pressed', /^(true|false)$/);
  });

  test('has the label, the idle scan status and the disabled downloads', async ({ page }) => {
    await page.goto('./');
    await expect(page.locator('#label')).toHaveCount(1);
    await expect(page.locator('#content-error')).toHaveCount(1);
    const status = page.locator('#scan-status');
    await expect(status).toHaveCount(1);
    await expect(status).toHaveAttribute('aria-live', 'polite');
    await expect(status).toHaveAttribute('data-status', 'idle');
    for (const id of ['download-png', 'download-svg', 'download-stl']) {
      const button = page.locator(`#downloads #${id}`);
      await expect(button).toHaveCount(1);
      await expect(button).toBeDisabled();
    }
    await expect(page.locator('#downloads #stl-info')).toHaveCount(1);
  });

  test('has the wordmark and the privacy line', async ({ page }) => {
    await page.goto('./');
    await expect(page.getByText('Relief', { exact: true }).first()).toHaveCount(1);
    await expect(
      page.getByText('Made in your browser. Nothing you type is sent anywhere.'),
    ).toHaveCount(1);
  });

  test('keeps the content security policy of the design', async ({ page }) => {
    await page.goto('./');
    const content = await page
      .locator('meta[http-equiv="Content-Security-Policy"]')
      .getAttribute('content');
    expect(content).toBe(CSP);
  });

  test('gives every form control an accessible name', async ({ page }) => {
    await page.goto('./');
    const unnamed = await page.evaluate(() => {
      const missing: string[] = [];
      for (const el of document.querySelectorAll('input, select, textarea, button')) {
        const byLabelledBy = (el.getAttribute('aria-labelledby') ?? '')
          .split(/\s+/)
          .map((id) => document.getElementById(id)?.textContent ?? '')
          .join('')
          .trim();
        const labels = 'labels' in el ? Array.from((el as HTMLInputElement).labels ?? []) : [];
        const byLabel = labels
          .map((l) => l.textContent ?? '')
          .join('')
          .trim();
        const name =
          el.getAttribute('aria-label')?.trim() ||
          byLabelledBy ||
          byLabel ||
          (el.tagName === 'BUTTON' ? (el.textContent ?? '').trim() : '') ||
          el.getAttribute('title')?.trim() ||
          '';
        if (!name) missing.push(el.id || el.outerHTML.slice(0, 60));
      }
      return missing;
    });
    expect(unnamed).toEqual([]);
  });
});

async function boot(page: Page, query = '?render=flat'): Promise<string[]> {
  const errors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(e.message));
  await openStage(page, query);
  return errors;
}

test.describe('boot', () => {
  test('exposes the application context on window', async ({ page }) => {
    await boot(page);
    const shape = await page.evaluate(() => {
      const h = (window as unknown as { __relief?: Handle }).__relief;
      return {
        hasStore: typeof h?.store?.get === 'function' && typeof h?.store?.set === 'function',
        hasRenderer: typeof h?.getRenderer === 'function',
        mode: h?.getRenderer().mode,
      };
    });
    expect(shape).toEqual({ hasStore: true, hasRenderer: true, mode: 'flat' });
  });

  test('starts with empty text, level M, Plaster, orbit view and an idle scan', async ({
    page,
  }) => {
    await boot(page);
    const state = await page.evaluate(() => {
      const s = (window as unknown as { __relief: Handle }).__relief.store.get();
      return {
        content: s.content,
        ecc: s.ecc,
        presetId: s.presetId,
        view: s.view,
        mode: s.mode,
        scan: s.scan,
      };
    });
    expect(state).toEqual({
      content: { type: 'text', text: '' },
      ecc: 'M',
      presetId: 'plaster',
      view: 'orbit',
      mode: 'flat',
      scan: { status: 'idle' },
    });
  });

  test('raises the render generation once the first code is shown', async ({ page }) => {
    await boot(page);
    const generation = await page.evaluate(
      () => (window as unknown as { __relief: Handle }).__relief.store.get().renderGeneration,
    );
    expect(generation).toBeGreaterThanOrEqual(1);
  });

  test('loads without console errors', async ({ page }) => {
    const errors = await boot(page);
    await setText(page, 'https://example.com/relief');
    expect(errors).toEqual([]);
  });
});

test.describe('stage attributes', () => {
  test('carries the mode, view, settled state, role, tab stop and label of the specimen', async ({
    page,
  }) => {
    await boot(page);
    const stage = page.locator('#stage');
    await expect(stage).toHaveAttribute('data-mode', 'flat');
    await expect(stage).toHaveAttribute('data-view', 'orbit');
    await expect(stage).toHaveAttribute('data-settled', 'true');
    await expect(stage).toHaveAttribute('role', 'img');
    await expect(stage).toHaveAttribute('tabindex', '0');
    await expect(stage).toHaveAttribute(
      'aria-label',
      `QR code sculpture encoding: ${await specimenOf(page)}`,
    );
  });

  test('follows the payload in its label', async ({ page }) => {
    await boot(page);
    await setText(page, 'https://example.com/relief');
    await expect(page.locator('#stage')).toHaveAttribute(
      'aria-label',
      'QR code sculpture encoding: https://example.com/relief',
    );
  });

  test('says that no code is shown when the content is in error', async ({ page }) => {
    await boot(page);
    await setContent(page, {
      type: 'wifi',
      ssid: '',
      password: '',
      security: 'NONE',
      hidden: false,
    });
    await page.locator('#stage[data-settled="true"]').waitFor();
    const label = await page.locator('#stage').getAttribute('aria-label');
    expect(label).toMatch(/no code/i);
    expect(label).not.toContain('encoding:');
  });

  test('is unsettled at once after a content change and settled again later', async ({ page }) => {
    await boot(page);
    const during = await page.evaluate(() => {
      (window as unknown as { __relief: { store: { set(p: unknown): void } } }).__relief.store.set({
        content: { type: 'text', text: 'changing' },
      });
      return document.querySelector('#stage')?.getAttribute('data-settled');
    });
    expect(during).toBe('false');
    await expect(page.locator('#stage')).toHaveAttribute('data-settled', 'true');
  });

  test('follows the view in the store', async ({ page }) => {
    await boot(page);
    await page.evaluate(() => {
      (window as unknown as { __relief: { store: { set(p: unknown): void } } }).__relief.store.set({
        view: 'top',
      });
    });
    await expect(page.locator('#stage')).toHaveAttribute('data-view', 'top');
  });
});
