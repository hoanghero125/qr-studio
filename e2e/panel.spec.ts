import { expect, type Page, test } from '@playwright/test';
import { openStage, specimenOf, storeView, typeText, typeWifi, waitSettled } from './helpers';
import { waitFinal } from './scanHelpers';

const LINK = 'https://example.com/relief';
const SECRET = 'S3cret-pass;word';

test.beforeEach(async ({ page }) => {
  await openStage(page, '?render=flat');
});

async function pressedTypes(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    Array.from(document.querySelectorAll('[data-content-type]'))
      .filter((b) => b.getAttribute('aria-pressed') === 'true')
      .map((b) => b.getAttribute('data-content-type') ?? ''),
  );
}

async function pressedLevels(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    Array.from(document.querySelectorAll('[data-ecc]'))
      .filter((b) => b.getAttribute('aria-pressed') === 'true')
      .map((b) => b.getAttribute('data-ecc') ?? ''),
  );
}

test.describe('content type switch', () => {
  test('shows the Wi-Fi fields and hides the text field when Wi-Fi is chosen', async ({ page }) => {
    await page.locator('[data-content-type="wifi"]').click();
    expect((await storeView(page)).content.type).toBe('wifi');
    await expect(page.locator('.wifi-fields')).toBeVisible();
    await expect(page.locator('#content-text')).toBeHidden();
    await expect(page.locator('label[for="content-text"]')).toBeHidden();
    expect(await pressedTypes(page)).toEqual(['wifi']);
  });

  test('shows the text field and hides the Wi-Fi fields when text is chosen again', async ({
    page,
  }) => {
    await page.locator('[data-content-type="wifi"]').click();
    await expect(page.locator('.wifi-fields')).toBeVisible();
    await page.locator('[data-content-type="text"]').click();
    expect((await storeView(page)).content.type).toBe('text');
    await expect(page.locator('#content-text')).toBeVisible();
    await expect(page.locator('label[for="content-text"]')).toBeVisible();
    await expect(page.locator('.wifi-fields')).toBeHidden();
    expect(await pressedTypes(page)).toEqual(['text']);
  });

  test('starts on text with the text field shown', async ({ page }) => {
    expect(await pressedTypes(page)).toEqual(['text']);
    await expect(page.locator('#content-text')).toBeVisible();
    await expect(page.locator('.wifi-fields')).toBeHidden();
  });

  test('keeps the text and its code across a visit to Wi-Fi', async ({ page }) => {
    await typeText(page, LINK);
    await waitSettled(page);
    await page.locator('[data-content-type="wifi"]').click();
    await waitSettled(page);
    await page.locator('[data-content-type="text"]').click();
    await waitSettled(page);
    await expect(page.locator('#content-text')).toHaveValue(LINK);
    const s = await storeView(page);
    expect(s.content).toEqual({ type: 'text', text: LINK });
    expect(s.encoded.ok && s.encoded.payload).toBe(LINK);
  });

  test('keeps the Wi-Fi fields across a visit to text', async ({ page }) => {
    await typeWifi(page, { ssid: 'Cafe', password: 'secret-pass', security: 'WEP', hidden: true });
    await waitSettled(page);
    await page.locator('[data-content-type="text"]').click();
    await waitSettled(page);
    await page.locator('[data-content-type="wifi"]').click();
    await waitSettled(page);
    await expect(page.locator('#wifi-ssid')).toHaveValue('Cafe');
    await expect(page.locator('#wifi-password')).toHaveValue('secret-pass');
    await expect(page.locator('#wifi-security')).toHaveValue('WEP');
    await expect(page.locator('#wifi-hidden')).toBeChecked();
    expect((await storeView(page)).content).toEqual({
      type: 'wifi',
      ssid: 'Cafe',
      password: 'secret-pass',
      security: 'WEP',
      hidden: true,
    });
  });
});

test.describe('text', () => {
  test('puts what is typed in the store, encodes it trimmed and settles again', async ({
    page,
  }) => {
    const before = (await storeView(page)).renderGeneration;
    await typeText(page, `  ${LINK}  `);
    await expect
      .poll(async () => (await storeView(page)).content)
      .toEqual({
        type: 'text',
        text: `  ${LINK}  `,
      });
    await waitSettled(page);
    const s = await storeView(page);
    expect(s.renderGeneration).toBeGreaterThan(before);
    expect(s.encoded.ok && s.encoded.payload).toBe(LINK);
  });

  test('unsettles the stage at once when typing and settles it after the debounce', async ({
    page,
  }) => {
    await page.locator('#content-text').fill('one more thing');
    await expect(page.locator('#stage')).toHaveAttribute('data-settled', 'false');
    await waitSettled(page);
  });

  test('shows the specimen again when the field is cleared', async ({ page }) => {
    await typeText(page, LINK);
    await waitSettled(page);
    const typed = await storeView(page);
    expect(typed.encoded.ok && typed.encoded.payload).toBe(LINK);
    await page.locator('#content-text').fill('');
    await waitSettled(page);
    const s = await storeView(page);
    expect(s.encoded.ok && s.encoded.payload).toBe(await specimenOf(page));
    await expect(page.locator('#content-error')).toBeEmpty();
  });
});

test.describe('Wi-Fi', () => {
  test('encodes the escaped example typed into the fields', async ({ page }) => {
    await typeWifi(page, {
      ssid: 'Cafe; Luna',
      password: 'p:ass"word',
      security: 'WPA',
      hidden: false,
    });
    await waitSettled(page);
    const s = await storeView(page);
    expect(s.content).toEqual({
      type: 'wifi',
      ssid: 'Cafe; Luna',
      password: 'p:ass"word',
      security: 'WPA',
      hidden: false,
    });
    expect(s.encoded.ok && s.encoded.payload).toBe('WIFI:T:WPA;S:Cafe\\; Luna;P:p\\:ass\\"word;;');
  });

  test('encodes an open hidden network', async ({ page }) => {
    await typeWifi(page, { ssid: 'Guest', password: '', security: 'NONE', hidden: true });
    await waitSettled(page);
    const s = await storeView(page);
    expect(s.content).toMatchObject({
      type: 'wifi',
      ssid: 'Guest',
      security: 'NONE',
      hidden: true,
    });
    expect(s.encoded.ok && s.encoded.payload).toBe('WIFI:T:nopass;S:Guest;H:true;;');
  });

  test('offers WPA, WEP and none as security', async ({ page }) => {
    await page.locator('[data-content-type="wifi"]').click();
    const values = await page
      .locator('#wifi-security option')
      .evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value));
    expect(values).toEqual(['WPA', 'WEP', 'NONE']);
  });

  test('disables the password for no security and enables it again with its value kept', async ({
    page,
  }) => {
    await page.locator('[data-content-type="wifi"]').click();
    await page.locator('#wifi-password').fill('abcdefgh');
    await page.locator('#wifi-security').selectOption('NONE');
    await expect(page.locator('#wifi-password')).toBeDisabled();
    await page.locator('#wifi-security').selectOption('WEP');
    await expect(page.locator('#wifi-password')).toBeEnabled();
    await expect(page.locator('#wifi-password')).toHaveValue('abcdefgh');
    await page.locator('#wifi-security').selectOption('WPA');
    await expect(page.locator('#wifi-password')).toBeEnabled();
    await expect(page.locator('#wifi-password')).toHaveValue('abcdefgh');
    expect((await storeView(page)).content).toMatchObject({
      type: 'wifi',
      password: 'abcdefgh',
      security: 'WPA',
    });
  });
});

test.describe('error correction', () => {
  test('presses exactly the chosen level and puts it in the store', async ({ page }) => {
    expect(await pressedLevels(page)).toEqual(['M']);
    for (const level of ['L', 'Q', 'H', 'M']) {
      await page.locator(`[data-ecc="${level}"]`).click();
      expect((await storeView(page)).ecc).toBe(level);
      expect(await pressedLevels(page)).toEqual([level]);
    }
  });

  test('makes the code larger at H than at L for the same text', async ({ page }) => {
    await typeText(page, LINK);
    await page.locator('[data-ecc="L"]').click();
    await waitSettled(page);
    const low = await storeView(page);
    await page.locator('[data-ecc="H"]').click();
    await waitSettled(page);
    const high = await storeView(page);
    expect(low.encoded.ok && high.encoded.ok).toBe(true);
    if (!low.encoded.ok || !high.encoded.ok) return;
    expect(high.encoded.size).toBeGreaterThan(low.encoded.size);
    expect(high.encoded.payload).toBe(low.encoded.payload);
  });
});

test.describe('content errors', () => {
  test('names a missing network name and marks the name field', async ({ page }) => {
    await page.locator('[data-content-type="wifi"]').click();
    await waitSettled(page);
    const s = await storeView(page);
    expect(s.encoded.ok).toBe(false);
    const error = page.locator('#content-error');
    await expect(error).toHaveAttribute('data-code', 'WIFI_SSID_REQUIRED');
    await expect(error).toHaveText(s.encoded.ok ? '' : s.encoded.message);
    await expect(page.locator('#wifi-ssid')).toHaveAttribute('aria-invalid', 'true');
    await expect(page.locator('#wifi-password')).not.toHaveAttribute('aria-invalid', 'true');
  });

  test('names a short WPA password and marks the password field', async ({ page }) => {
    await typeWifi(page, { ssid: 'Home', password: 'abcdefg', security: 'WPA', hidden: false });
    await waitSettled(page);
    await expect(page.locator('#content-error')).toHaveAttribute(
      'data-code',
      'WIFI_PASSWORD_LENGTH',
    );
    await expect(page.locator('#content-error')).not.toBeEmpty();
    await expect(page.locator('#wifi-password')).toHaveAttribute('aria-invalid', 'true');
    await expect(page.locator('#wifi-ssid')).not.toHaveAttribute('aria-invalid', 'true');
  });

  test('names a network name that is too long and marks the name field', async ({ page }) => {
    await typeWifi(page, {
      ssid: 'a'.repeat(33),
      password: 'abcdefgh',
      security: 'WPA',
      hidden: false,
    });
    await waitSettled(page);
    await expect(page.locator('#content-error')).toHaveAttribute('data-code', 'WIFI_SSID_TOO_LONG');
    await expect(page.locator('#wifi-ssid')).toHaveAttribute('aria-invalid', 'true');
  });

  test('names a text over the capacity and marks the text field', async ({ page }) => {
    await typeText(page, 'a'.repeat(2500));
    await waitSettled(page);
    await expect(page.locator('#content-error')).toHaveAttribute('data-code', 'TOO_LONG');
    await expect(page.locator('#content-error')).not.toBeEmpty();
    await expect(page.locator('#content-text')).toHaveAttribute('aria-invalid', 'true');
  });

  test('clears the message, the code and every invalid mark when the content is fixed', async ({
    page,
  }) => {
    await typeText(page, 'a'.repeat(2500));
    await waitSettled(page);
    await expect(page.locator('#content-error')).toHaveAttribute('data-code', 'TOO_LONG');
    await typeText(page, LINK);
    await waitSettled(page);
    await expect(page.locator('#content-error')).toBeEmpty();
    await expect(page.locator('#content-error')).not.toHaveAttribute('data-code', /.*/);
    await expect(page.locator('[aria-invalid="true"]')).toHaveCount(0);
  });

  test('shows no error and no invalid mark for the opening specimen', async ({ page }) => {
    await expect(page.locator('#content-error')).toBeEmpty();
    await expect(page.locator('#content-error')).not.toHaveAttribute('data-code', /.*/);
    await expect(page.locator('[aria-invalid="true"]')).toHaveCount(0);
  });

  test('moves the invalid mark when the error moves to another field', async ({ page }) => {
    await typeWifi(page, { ssid: '', password: 'abcdefg', security: 'WPA', hidden: false });
    await waitSettled(page);
    await expect(page.locator('#wifi-ssid')).toHaveAttribute('aria-invalid', 'true');
    await page.locator('#wifi-ssid').fill('Home');
    await waitSettled(page);
    await expect(page.locator('#wifi-ssid')).not.toHaveAttribute('aria-invalid', 'true');
    await expect(page.locator('#wifi-password')).toHaveAttribute('aria-invalid', 'true');
  });
});

test.describe('limits and field attributes', () => {
  test('caps the length of each field one above its rule', async ({ page }) => {
    await expect(page.locator('#content-text')).toHaveAttribute('maxlength', '4096');
    await expect(page.locator('#wifi-ssid')).toHaveAttribute('maxlength', '33');
    await expect(page.locator('#wifi-password')).toHaveAttribute('maxlength', '64');
  });

  test('turns off spell checking, capitals and autofill on the Wi-Fi fields', async ({ page }) => {
    for (const id of ['wifi-ssid', 'wifi-password']) {
      const field = page.locator(`#${id}`);
      await expect(field, id).toHaveAttribute('spellcheck', 'false');
      await expect(field, id).toHaveAttribute('autocapitalize', 'off');
      await expect(field, id).toHaveAttribute('autocomplete', 'off');
    }
  });

  test('shows an error instead of cutting a long network name down to a valid one', async ({
    page,
  }) => {
    await page.locator('[data-content-type="wifi"]').click();
    await page.locator('#wifi-ssid').pressSequentially('a'.repeat(40));
    await waitSettled(page);
    expect(await page.locator('#wifi-ssid').inputValue()).toHaveLength(33);
    await expect(page.locator('#content-error')).toHaveAttribute('data-code', 'WIFI_SSID_TOO_LONG');
  });
});

test.describe('the Wi-Fi password stays private', () => {
  test.beforeEach(async ({ page }) => {
    await typeWifi(page, { ssid: 'Home Net', password: SECRET, security: 'WPA', hidden: false });
    await waitSettled(page);
  });

  test('puts no panel control inside a form', async ({ page }) => {
    const inForm = await page.evaluate(() =>
      Array.from(
        document.querySelectorAll('#panel input, #panel select, #panel textarea, #panel button'),
      )
        .filter((el) => el.closest('form'))
        .map((el) => el.id || el.tagName),
    );
    expect(inForm).toEqual([]);
    expect(await page.locator('form').count()).toBe(0);
  });

  test('stays on the same page, with no request, when Enter is pressed in the fields', async ({
    page,
  }) => {
    // The scan check fetches its own decoder lazily; let that finish before recording.
    await waitFinal(page);
    const hrefBefore = page.url();
    const requests: string[] = [];
    let navigations = 0;
    page.on('request', (r) => requests.push(r.url()));
    page.on('framenavigated', () => navigations++);
    for (const sel of ['#wifi-ssid', '#wifi-password', '#wifi-security', '#wifi-hidden']) {
      await page.locator(sel).focus();
      await page.keyboard.press('Enter');
    }
    for (const level of ['L', 'M', 'Q', 'H']) {
      await page.locator(`[data-ecc="${level}"]`).focus();
      await page.keyboard.press('Enter');
    }
    await waitSettled(page);
    expect(page.url()).toBe(hrefBefore);
    expect(navigations).toBe(0);
    expect(requests).toEqual([]);
  });

  test('keeps the password out of every attribute, the title, the address and storage', async ({
    page,
  }) => {
    const found = await page.evaluate((secret) => {
      const hits: string[] = [];
      const part = secret.slice(0, 6);
      for (const el of document.querySelectorAll('*')) {
        for (const attr of Array.from(el.attributes)) {
          if (attr.value.includes(part)) hits.push(`${el.tagName}[${attr.name}]`);
        }
      }
      if (document.title.includes(part)) hits.push('title');
      if (location.href.includes(part)) hits.push('href');
      if (document.documentElement.outerHTML.includes(part)) hits.push('markup');
      for (const store of [localStorage, sessionStorage]) {
        for (let i = 0; i < store.length; i++) {
          const k = store.key(i) ?? '';
          if (k.includes(part) || (store.getItem(k) ?? '').includes(part))
            hits.push(`storage ${k}`);
        }
      }
      return {
        hits,
        local: Object.keys(localStorage),
        session: Object.keys(sessionStorage),
      };
    }, SECRET);
    expect(found.hits).toEqual([]);
    for (const key of [...found.local, ...found.session]) expect(key).toBe('relief.mode');
  });

  test('names the network on the stage and not the password', async ({ page }) => {
    const label = (await page.locator('#stage').getAttribute('aria-label')) ?? '';
    expect(label).toContain('Home Net');
    expect(label).not.toContain('S3cret');
    expect(label).not.toMatch(/WIFI:/);
  });
});

test.describe('the stage label for text', () => {
  test('still states the content', async ({ page }) => {
    await typeText(page, LINK);
    await waitSettled(page);
    await expect(page.locator('#stage')).toHaveAttribute(
      'aria-label',
      `QR code sculpture encoding: ${LINK}`,
    );
  });
});
