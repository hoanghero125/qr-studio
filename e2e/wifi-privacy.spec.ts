import { expect, type Page, test } from '@playwright/test';
import { openStage, typeText, typeWifi } from './helpers';
import {
  collectConsole,
  renderGeneration,
  setContentRaw,
  waitFinal,
  waitGenerationAbove,
} from './scanHelpers';

test('a Wi-Fi password appears nowhere in the page outside the password field', async ({
  page,
}) => {
  const password = 'Zq7-distinct-pw-4821';
  await openStage(page);
  const before = await renderGeneration(page);
  await setContentRaw(page, {
    type: 'wifi',
    ssid: 'Cafe Luna',
    password,
    security: 'WPA',
    hidden: false,
  });
  await waitGenerationAbove(page, before);
  const shown = await waitFinal(page);
  expect(shown.status).toBe('pass');
  await expect(page.locator('#scan-status')).toContainText('Reads: Wi-Fi network "Cafe Luna"');

  const hits = await page.evaluate((needle) => {
    const found: string[] = [];
    for (const el of document.querySelectorAll('*')) {
      for (const attr of el.attributes) {
        if (attr.value.includes(needle)) found.push(`${el.tagName}[${attr.name}]`);
      }
      const own = Array.from(el.childNodes).some(
        (n) => n.nodeType === Node.TEXT_NODE && (n.textContent ?? '').includes(needle),
      );
      if (own) found.push(`${el.tagName} text`);
    }
    return found;
  }, password);
  expect(hits).toEqual([]);
});

const PASSWORD = 'Zq7-distinct-pw-4821';

/** Installs a sampler that reads the whole page on every change, every frame and every 25 ms. */
async function startSampler(page: Page): Promise<void> {
  await page.evaluate((needle) => {
    const w = window as unknown as {
      __leaks: string[];
      __stale: string[];
      __relief: {
        store: {
          get(): {
            content: { type: string; ssid?: string };
            encoded: { ok: boolean; value?: { payload: string } };
          };
        };
      };
    };
    w.__leaks = [];
    w.__stale = [];
    const sample = () => {
      for (const el of document.querySelectorAll('*')) {
        const own = el.id === 'wifi-password';
        for (const attr of el.attributes) {
          if (own && attr.name === 'value') continue;
          if (attr.value.includes(needle)) w.__leaks.push(`${el.tagName}[${attr.name}]`);
        }
        if (!own && (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)) {
          if (el.value.includes(needle)) w.__leaks.push(`${el.tagName}#${el.id}.value`);
        }
        for (const n of el.childNodes) {
          if (n.nodeType === Node.TEXT_NODE && (n.textContent ?? '').includes(needle)) {
            w.__leaks.push(`${el.tagName} text`);
          }
        }
      }
      if (document.title.includes(needle)) w.__leaks.push('title');

      const state = w.__relief.store.get();
      const content = state.content;
      const status = document.querySelector('#scan-status');
      const network = status?.textContent?.match(/Wi-Fi network "([^"]*)"/);
      if (network && (content.type !== 'wifi' || content.ssid !== network[1])) {
        w.__stale.push(`network ${network[1]} while content is ${content.type}`);
      }
      const decoded = status?.querySelector('.scan-decoded');
      const payload = state.encoded.ok ? state.encoded.value?.payload : undefined;
      if (decoded && (content.type !== 'text' || payload !== decoded.textContent)) {
        w.__stale.push(`decoded ${decoded.textContent} while content is ${content.type}`);
      }
    };
    new MutationObserver(sample).observe(document.documentElement, {
      attributes: true,
      childList: true,
      characterData: true,
      subtree: true,
    });
    const tick = () => {
      sample();
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    setInterval(sample, 25);
  }, PASSWORD);
}

async function readSampler(page: Page): Promise<{ leaks: string[]; stale: string[] }> {
  return page.evaluate(() => {
    const w = window as unknown as { __leaks: string[]; __stale: string[] };
    return { leaks: [...new Set(w.__leaks)], stale: [...new Set(w.__stale)] };
  });
}

test.describe('switching the content type through the real fields', () => {
  test('never lets the Wi-Fi password into the page, and never shows a stale verdict', async ({
    page,
  }) => {
    const messages = collectConsole(page);
    await openStage(page);
    await typeWifi(page, { ssid: 'Cafe Luna', password: PASSWORD, security: 'WPA', hidden: false });
    const shown = await waitFinal(page);
    expect(shown.status).toBe('pass');
    await expect(page.locator('#scan-status')).toContainText('Reads: Wi-Fi network "Cafe Luna"');

    await startSampler(page);
    await page.locator('[data-content-type="text"]').click();
    await page.waitForTimeout(2000);
    expect(await readSampler(page), 'right after the switch to text').toEqual({
      leaks: [],
      stale: [],
    });

    await page.locator('#content-text').fill('plain note for the wall');
    await page.waitForTimeout(1000);
    await waitFinal(page);
    expect(await readSampler(page), 'after typing a text value').toEqual({ leaks: [], stale: [] });
    await expect(page.locator('#scan-status')).toContainText('plain note for the wall');

    await page.locator('[data-content-type="wifi"]').click();
    await page.waitForTimeout(2000);
    expect(await readSampler(page), 'after the switch back to Wi-Fi').toEqual({
      leaks: [],
      stale: [],
    });
    await waitFinal(page);
    expect(await readSampler(page), 'after the verdict for Wi-Fi').toEqual({
      leaks: [],
      stale: [],
    });

    expect(messages.filter((m) => m.includes(PASSWORD))).toEqual([]);
  });
});

test('puts #scan-status into checking within 100 ms of one more character', async ({ page }) => {
  await openStage(page);
  await typeText(page, 'https://example.com/relief');
  const before = await waitFinal(page);
  expect(before.status).toBe('pass');

  await page.evaluate(() => {
    const w = window as unknown as {
      __seen: { atInput: number; firstChecking: number | null; at100: string | null };
    };
    const status = document.querySelector('#scan-status') as HTMLElement;
    w.__seen = { atInput: 0, firstChecking: null, at100: null };
    document.addEventListener(
      'input',
      () => {
        w.__seen.atInput = performance.now();
        setTimeout(() => {
          w.__seen.at100 = status.dataset.status ?? null;
        }, 100);
      },
      { capture: true, once: true },
    );
    new MutationObserver(() => {
      if (
        w.__seen.atInput &&
        w.__seen.firstChecking === null &&
        status.dataset.status === 'checking'
      ) {
        w.__seen.firstChecking = performance.now();
      }
    }).observe(status, { attributes: true, attributeFilter: ['data-status'] });
  });
  await page.locator('#content-text').press('x');
  await page.waitForFunction(
    () => (window as unknown as { __seen: { at100: string | null } }).__seen.at100 !== null,
  );
  const seen = await page.evaluate(
    () =>
      (
        window as unknown as {
          __seen: { atInput: number; firstChecking: number | null; at100: string | null };
        }
      ).__seen,
  );
  expect(seen.at100, 'status 100 ms after the character').toBe('checking');
  expect(seen.firstChecking, 'the status went to checking').not.toBeNull();
  expect((seen.firstChecking ?? Number.POSITIVE_INFINITY) - seen.atInput).toBeLessThanOrEqual(100);
});
