import { expect, test } from '@playwright/test';
import { PRESETS } from '../src/presets';
import { CORPUS } from '../test/fixtures/corpus';
import { openRelief, openStage, RELIEF_TEST_TIMEOUT, reliefWait, waitSettled } from './helpers';
import {
  collectConsole,
  forceCapture,
  readTrace,
  renderGeneration,
  setContentError,
  setPayload,
  setPayloadAndWait,
  startTrace,
  statusSnapshot,
  waitFinal,
  waitGenerationAbove,
} from './scanHelpers';

test.describe.configure({ timeout: reliefWait(RELIEF_TEST_TIMEOUT) });

const LINK = 'https://example.com/relief';
const MIN_CONTRAST = 0.4;
const MARGINAL_TEXT =
  'Reads, with little margin. Try a higher error-correction level or the flat view.';
const RELIEF_FAIL_TEXT = 'This view does not read. The flat version does.';
const FLAT_FAIL_TEXT = 'This code does not read.';
const SLOW_NOTICE = 'Switched to the flat view to keep things smooth.';
const LOST_NOTICE = 'The 3D view stopped working, so this is the flat view.';

type Handle = {
  __relief: {
    store: {
      get(): { fallbackReason?: string };
      set(patch: Record<string, unknown>): void;
    };
  };
};

const levels = ['L', 'H'] as const;

test.describe('every preset reads', () => {
  for (const preset of PRESETS) {
    test(`in flat mode: ${preset.id}, every corpus payload at levels L and H`, async ({ page }) => {
      await openStage(page, '?render=flat');
      await page.evaluate((id) => {
        (window as unknown as Handle).__relief.store.set({ presetId: id });
      }, preset.id);
      await waitSettled(page);
      for (const entry of CORPUS) {
        for (const ecc of levels) {
          const shown = await setPayloadAndWait(page, entry.payload, ecc);
          const label = `${preset.id} / ${entry.name} / ${ecc}`;
          expect(shown.status, label).toBe('pass');
          expect(shown.contrast, label).toBeGreaterThanOrEqual(MIN_CONTRAST);
          expect(shown.generation, label).toBe(String(shown.storeGeneration));
          expect(shown.text, label).toContain(entry.payload);
        }
      }
    });

    test(`in relief mode: ${preset.id}, every corpus payload at levels L and H`, async ({
      page,
    }) => {
      test.setTimeout(reliefWait(RELIEF_TEST_TIMEOUT) * 4);
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await openRelief(page);
      await page.evaluate((id) => {
        (window as unknown as Handle).__relief.store.set({ presetId: id });
      }, preset.id);
      await waitSettled(page);
      for (const entry of CORPUS) {
        for (const ecc of levels) {
          const shown = await setPayloadAndWait(page, entry.payload, ecc);
          const label = `${preset.id} / ${entry.name} / ${ecc}`;
          expect(shown.status, label).toBe('pass');
          expect(shown.contrast, label).toBeGreaterThanOrEqual(MIN_CONTRAST);
          expect(shown.generation, label).toBe(String(shown.storeGeneration));
          expect(shown.text, label).toContain(entry.payload);
        }
      }
    });
  }
});

test.describe('the status line', () => {
  test('keeps aria-live polite and shows a verdict with three decimals of contrast and the generation', async ({
    page,
  }) => {
    await openStage(page);
    const shown = await setPayloadAndWait(page, LINK);
    await expect(page.locator('#scan-status')).toHaveAttribute('aria-live', 'polite');
    expect(shown.status).toBe('pass');
    expect(await page.locator('#scan-status').getAttribute('data-contrast')).toMatch(/^\d\.\d{3}$/);
    expect(shown.generation).toBe(String(await renderGeneration(page)));
    await expect(page.locator('#scan-status')).toContainText('Reads.');
    await expect(page.locator('#scan-status')).toContainText(LINK);
  });

  test('shows the content error, without a contrast or a generation, when there is nothing to encode', async ({
    page,
  }) => {
    await openStage(page);
    await setPayloadAndWait(page, LINK);
    await setContentError(page);
    await page.waitForFunction(
      () =>
        !(
          window as unknown as { __relief: { store: { get(): { encoded: { ok: boolean } } } } }
        ).__relief.store.get().encoded.ok,
    );
    const message = await page.evaluate(() => {
      const e = (
        window as unknown as { __relief: { store: { get(): { encoded: unknown } } } }
      ).__relief.store.get().encoded as { ok: boolean; error?: { message: string } };
      return e.error?.message ?? '';
    });
    const status = page.locator('#scan-status');
    await expect(status).toHaveAttribute('data-status', 'idle');
    await expect(status).toContainText(message);
    expect(await status.getAttribute('data-contrast')).toBeNull();
    expect(await status.getAttribute('data-generation')).toBeNull();
    await expect(page.locator('#scan-to-flat')).toHaveCount(0);
  });

  test('goes through "Checking..." on the way to the verdict of a new content', async ({
    page,
  }) => {
    await openStage(page);
    await setPayloadAndWait(page, LINK);
    await startTrace(page);
    const before = await renderGeneration(page);
    await setPayload(page, 'https://example.com/another');
    await waitGenerationAbove(page, before);
    const shown = await waitFinal(page);
    expect(shown.status).toBe('pass');
    const trace = await readTrace(page);
    const checkingAt = trace.findIndex((s) => s.status === 'checking');
    expect(checkingAt).toBeGreaterThanOrEqual(0);
    expect(trace[checkingAt]?.text).toContain('Checking...');
    expect(trace.findIndex((s, i) => i > checkingAt && s.status === 'pass')).toBeGreaterThan(
      checkingAt,
    );
  });

  test('follows what is typed: the generation rises and the text names the new payload', async ({
    page,
  }) => {
    await openStage(page);
    const first = await setPayloadAndWait(page, 'https://example.com/first');
    const second = await setPayloadAndWait(page, 'https://example.com/second');
    expect(Number(second.generation)).toBeGreaterThan(Number(first.generation));
    expect(second.text).toContain('https://example.com/second');
    expect(second.text).not.toContain('https://example.com/first');
  });

  test('puts the payload in the text only, never parsed as markup', async ({ page }) => {
    await openStage(page);
    const payload = '<img src=x onerror="window.__pwned=1"><b>bold</b>';
    const shown = await setPayloadAndWait(page, payload);
    expect(shown.status).toBe('pass');
    expect(shown.text).toContain(payload);
    await expect(page.locator('#scan-status img')).toHaveCount(0);
    await expect(page.locator('#scan-status b')).toHaveCount(0);
    expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBe(
      undefined,
    );
  });

  test('keeps the payload out of data attributes, storage and the console', async ({ page }) => {
    const messages = collectConsole(page);
    await openStage(page);
    const payload = 'https://example.com/sentinel-9f3a1c';
    await setPayloadAndWait(page, payload);
    await page.waitForTimeout(300);
    const found = await page.evaluate((needle) => {
      const hits: string[] = [];
      for (const el of document.querySelectorAll('*')) {
        for (const attr of el.attributes) {
          if (attr.name.startsWith('data-') && attr.value.includes(needle)) hits.push(attr.name);
        }
      }
      for (const store of [localStorage, sessionStorage]) {
        for (let i = 0; i < store.length; i++) {
          const key = store.key(i) ?? '';
          if (key.includes(needle) || (store.getItem(key) ?? '').includes(needle)) hits.push(key);
        }
      }
      return hits;
    }, 'sentinel-9f3a1c');
    expect(found).toEqual([]);
    expect(messages.filter((m) => m.includes('sentinel-9f3a1c'))).toEqual([]);
  });
});

test.describe('verdicts on the page, flat mode', () => {
  test('a blank capture fails, says the code does not read and offers no way to switch', async ({
    page,
  }) => {
    await openStage(page);
    await setPayloadAndWait(page, LINK);
    await forceCapture(page, 'blank');
    const shown = await setPayloadAndWait(page, 'https://example.com/blank');
    expect(shown.status).toBe('fail');
    expect(shown.text).toContain(FLAT_FAIL_TEXT);
    await expect(page.locator('#scan-to-flat')).toHaveCount(0);
  });

  test('a low-contrast capture that still decodes is marginal, with its message and a low contrast', async ({
    page,
  }) => {
    await openStage(page);
    await setPayloadAndWait(page, LINK);
    await forceCapture(page, 'low-contrast');
    const shown = await setPayloadAndWait(page, 'https://example.com/pale');
    expect(shown.status).toBe('marginal');
    expect(shown.text).toContain(MARGINAL_TEXT);
    expect(shown.contrast).not.toBeNull();
    expect(shown.contrast).toBeLessThan(MIN_CONTRAST);
    await expect(page.locator('#scan-to-flat')).toHaveCount(0);
  });
});

test.describe('verdicts on the page, relief mode', () => {
  test('a blank capture fails with the switch to flat, which lands on a passing flat view', async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openRelief(page);
    await setPayloadAndWait(page, LINK);
    await forceCapture(page, 'blank');
    const shown = await setPayloadAndWait(page, 'https://example.com/blank');
    expect(shown.status).toBe('fail');
    expect(shown.text).toContain(RELIEF_FAIL_TEXT);

    const toFlat = page.locator('#scan-status #scan-to-flat');
    await expect(toFlat).toHaveCount(1);
    await expect(toFlat).toHaveText('Switch to flat');
    expect(await toFlat.evaluate((el) => el.tagName + (el as HTMLButtonElement).type)).toBe(
      'BUTTONbutton',
    );
    await toFlat.click();
    await expect(page.locator('#stage[data-mode="flat"]')).toBeVisible({
      timeout: reliefWait(60_000),
    });
    const after = await waitFinal(page);
    expect(after.status).toBe('pass');
    await expect(page.locator('#scan-to-flat')).toHaveCount(0);
  });
});

test.describe('fallback notice', () => {
  async function fallBack(page: import('@playwright/test').Page, detail: string) {
    await page.evaluate((d) => {
      document
        .querySelector('#stage')
        ?.dispatchEvent(new CustomEvent('relief-fallback', { detail: d }));
    }, detail);
    await expect(page.locator('#stage[data-mode="flat"]')).toBeVisible({
      timeout: reliefWait(60_000),
    });
    await waitSettled(page);
  }

  const reason = (page: import('@playwright/test').Page) =>
    page.evaluate(() => (window as unknown as Handle).__relief.store.get().fallbackReason);

  test('a slow fallback is kept in the store and explained, and the notice goes once the user toggles', async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openRelief(page);
    await setPayloadAndWait(page, LINK);
    await fallBack(page, 'slow');
    expect(await reason(page)).toBe('slow');
    await waitFinal(page);
    await expect(page.locator('#scan-status')).toContainText(SLOW_NOTICE);

    await page.locator('#view-flat').click(); // back to relief
    await expect(page.locator('#stage[data-mode="relief"][data-settled="true"]')).toBeVisible({
      timeout: reliefWait(90_000),
    });
    await page.locator('#view-flat').click(); // and to flat again
    await expect(page.locator('#stage[data-mode="flat"]')).toBeVisible({
      timeout: reliefWait(60_000),
    });
    await waitSettled(page);
    await waitFinal(page);
    expect(await reason(page)).toBeUndefined();
    await expect(page.locator('#scan-status')).not.toContainText(SLOW_NOTICE);
  });

  test('a lost context is explained in its own words, and any other reason is ignored', async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openRelief(page);
    await setPayloadAndWait(page, LINK);
    await fallBack(page, 'context-lost');
    expect(await reason(page)).toBe('context-lost');
    await waitFinal(page);
    await expect(page.locator('#scan-status')).toContainText(LOST_NOTICE);
    await expect(page.locator('#scan-status')).not.toContainText(SLOW_NOTICE);

    await page.locator('#view-flat').click();
    await expect(page.locator('#stage[data-mode="relief"][data-settled="true"]')).toBeVisible({
      timeout: reliefWait(90_000),
    });
    await fallBack(page, 'something-else');
    expect(await reason(page)).toBeUndefined();
    await waitFinal(page);
    const shown = await statusSnapshot(page);
    expect(shown.text).not.toContain(SLOW_NOTICE);
    expect(shown.text).not.toContain(LOST_NOTICE);
  });

  test('the notice is not shown in relief mode', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openRelief(page);
    await setPayloadAndWait(page, LINK);
    await page.evaluate(() => {
      (window as unknown as Handle).__relief.store.set({ fallbackReason: 'slow' });
    });
    await expect(page.locator('#stage')).toHaveAttribute('data-mode', 'relief');
    await expect(page.locator('#scan-status')).not.toContainText(SLOW_NOTICE);
  });
});
