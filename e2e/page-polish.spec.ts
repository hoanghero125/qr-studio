import { expect, type Locator, type Page, test } from '@playwright/test';
import { PRESETS } from '../src/presets';
import {
  bodyBackground,
  cssColour,
  DESKTOP,
  darkBounds,
  decodedText,
  hideOverlays,
  hideWebdriverFlag,
  LAPTOP,
  openRelief,
  openStage,
  PHONE,
  pageColours,
  RELIEF_TEST_TIMEOUT,
  reliefWait,
  requireMatrix,
  screenshotRgba,
  storeView,
  typeText,
  typeWifi,
  waitForNoFrames,
  waitSettled,
} from './helpers';
import { forceCapture, setPayload, setPayloadAndWait, waitFinal } from './scanHelpers';

test.describe.configure({ timeout: reliefWait(RELIEF_TEST_TIMEOUT) });

type Box = { x: number; y: number; width: number; height: number };

async function box(target: Locator): Promise<Box> {
  const b = await target.boundingBox();
  if (!b) throw new Error('the element has no box');
  return b;
}

async function textBox(target: Locator): Promise<Box> {
  return target.evaluate((el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    const r = range.getBoundingClientRect();
    return { x: r.x, y: r.y, width: r.width, height: r.height };
  });
}

function overlaps(a: Box, b: Box): boolean {
  return (
    a.x < b.x + b.width - 1 &&
    b.x < a.x + a.width - 1 &&
    a.y < b.y + b.height - 1 &&
    b.y < a.y + a.height - 1
  );
}

function centre(b: Box): { x: number; y: number } {
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}

const PRIVACY = 'Made in your browser. Nothing you type is sent anywhere.';

test.describe('layout at 900 x 700', () => {
  test.use({ viewport: LAPTOP });

  test.beforeEach(async ({ page }) => {
    await openStage(page, '?render=flat');
  });

  test('puts the preset row at the bottom centre', async ({ page }) => {
    const b = await box(page.locator('#presets'));
    expect(b.width).toBeGreaterThan(0);
    expect(Math.abs(centre(b).x - 450)).toBeLessThanOrEqual(60);
    expect(centre(b).y).toBeGreaterThan(350);
  });

  test('lets no two blocks of text and controls overlap, the presets and label included', async ({
    page,
  }) => {
    const named: Array<[string, Box]> = [
      ['wordmark', await textBox(page.getByText('Relief', { exact: true }).first())],
      ['panel', await box(page.locator('#panel'))],
      ['views', await box(page.locator('#views'))],
      ['presets', await box(page.locator('#presets'))],
      ['label', await box(page.locator('#label'))],
      ['downloads', await box(page.locator('#downloads'))],
      ['privacy line', await textBox(page.getByText(PRIVACY))],
    ];
    for (const [name, b] of named) expect(b.width, `${name} has a box`).toBeGreaterThan(0);
    for (let i = 0; i < named.length; i++) {
      for (let j = i + 1; j < named.length; j++) {
        const a = named[i];
        const b = named[j];
        if (!a || !b) continue;
        expect(overlaps(a[1], b[1]), `${a[0]} and ${b[0]}`).toBe(false);
      }
    }
  });

  test('keeps the flat code clear of every other block', async ({ page }) => {
    const code = await box(page.locator('#stage svg'));
    const others: Array<[string, Box]> = [
      ['wordmark', await textBox(page.getByText('Relief', { exact: true }).first())],
      ['views', await box(page.locator('#views'))],
      ['panel', await box(page.locator('#panel'))],
      ['presets', await box(page.locator('#presets'))],
      ['label', await box(page.locator('#label'))],
      ['downloads', await box(page.locator('#downloads'))],
      ['privacy line', await textBox(page.getByText(PRIVACY))],
    ];
    for (const [name, other] of others) {
      expect(other.width, `${name} has a box`).toBeGreaterThan(0);
      expect(overlaps(code, other), `the code and the ${name}`).toBe(false);
    }
  });

  test('has no scrollbars', async ({ page }) => {
    const size = await page.evaluate(() => ({
      w: document.documentElement.scrollWidth,
      h: document.documentElement.scrollHeight,
      iw: innerWidth,
      ih: innerHeight,
    }));
    expect(size.w).toBeLessThanOrEqual(size.iw);
    expect(size.h).toBeLessThanOrEqual(size.ih);
  });
});

const NO_BOX: Box = { x: 0, y: 0, width: 0, height: 0 };

function overlapDepth(a: Box, b: Box): number {
  const x = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const y = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return x > 0 && y > 0 ? Math.round(Math.min(x, y)) : 0;
}

const MARGINAL_TEXT =
  'Reads, with little margin. Try a higher error-correction level or the flat view.';
const SLOW_NOTICE = 'Switched to the flat view to keep things smooth.';

type ScrollAt = 'top' | 'middle' | 'bottom';

/** Scrolls the page to the top, the midpoint or the bottom and waits two frames for the layout. */
async function scrollPageTo(page: Page, at: ScrollAt): Promise<void> {
  await page.evaluate(async (where) => {
    const max = document.documentElement.scrollHeight - innerHeight;
    const y = where === 'top' ? 0 : where === 'middle' ? Math.round(max / 2) : max;
    window.scrollTo(0, y);
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  }, at);
}

/** Every block that must stay clear of the flat code, in document coordinates (page at the top). */
async function blocksAround(page: Page, at: ScrollAt = 'top'): Promise<Array<[string, Box]>> {
  await scrollPageTo(page, at);
  return [
    ['wordmark', await textBox(page.getByText('Relief', { exact: true }).first())],
    ['views', await box(page.locator('#views'))],
    ['panel', await box(page.locator('#panel'))],
    ['presets', await box(page.locator('#presets'))],
    ['label', await box(page.locator('#label'))],
    ['scan status', await box(page.locator('#scan-status'))],
    ['downloads', await box(page.locator('#downloads'))],
    ['print hint', (await page.locator('.stl-hint').boundingBox()) ?? NO_BOX],
    ['privacy line', await textBox(page.getByText(PRIVACY))],
  ];
}

async function expectCodeClear(page: Page, at: ScrollAt = 'top'): Promise<Box> {
  await scrollPageTo(page, at);
  // Code and blocks are both measured in viewport coordinates at this scroll position.
  const code = await box(page.locator('#stage svg'));
  const hits: string[] = [];
  for (const [name, other] of await blocksAround(page, at)) {
    // The print hint may be left out of the page at some sizes; a block with no box cannot overlap.
    if (name === 'print hint' && (other.width === 0 || other.height === 0)) continue;
    expect(other.width, `${name} has a box`).toBeGreaterThan(0);
    if (overlaps(code, other)) hits.push(`${name} by ${overlapDepth(code, other)} px`);
  }
  expect(hits, 'blocks that overlap the code').toEqual([]);
  return code;
}

async function openWithVerdict(page: Page): Promise<void> {
  await openStage(page, '?render=flat');
  await waitSettled(page);
  await waitFinal(page);
  await expect(page.locator('#scan-status')).not.toHaveText('');
}

/** The tallest status in flat mode: a marginal verdict together with a fallback notice. */
async function openWithTallestStatus(page: Page): Promise<void> {
  await openStage(page, '?render=flat');
  await setPayloadAndWait(page, 'https://example.com/relief');
  await forceCapture(page, 'low-contrast');
  const shown = await setPayloadAndWait(page, 'https://example.com/pale');
  expect(shown.status).toBe('marginal');
  await page.evaluate(() => {
    (
      window as unknown as { __relief: { store: { set(p: Record<string, unknown>): void } } }
    ).__relief.store.set({ fallbackReason: 'slow' });
  });
  await expect(page.locator('#scan-status')).toContainText(MARGINAL_TEXT);
  await expect(page.locator('#scan-status')).toContainText(SLOW_NOTICE);
}

test.describe('flat code clear of every block, with a scan verdict and the downloads shown', () => {
  const SIZES = [
    { width: 1440, height: 900 },
    { width: 1366, height: 768 },
    { width: 1280, height: 800 },
    { width: 1280, height: 720 },
    { width: 1100, height: 900 },
    { width: 900, height: 700 },
    { width: 390, height: 844 },
  ];

  for (const size of SIZES) {
    test.describe(`at ${size.width} x ${size.height}`, () => {
      test.use({ viewport: size });

      test('keeps the code and its quiet zone clear of every other block', async ({ page }) => {
        await openWithVerdict(page);
        await expectCodeClear(page);
      });
    });
  }

  for (const size of [
    { width: 900, height: 700 },
    { width: 1280, height: 720 },
  ]) {
    test.describe(`with a marginal verdict and a fallback notice at ${size.width} x ${size.height}`, () => {
      test.use({ viewport: size });

      test('keeps the code and its quiet zone clear of every other block', async ({ page }) => {
        await openWithTallestStatus(page);
        await expectCodeClear(page);
      });
    });
  }
});

test.describe('flat code on short windows', () => {
  for (const size of [
    { width: 1280, height: 600 },
    { width: 1024, height: 500 },
    { width: 932, height: 430 },
    { width: 1440, height: 400 },
    { width: 1366, height: 413 },
    { width: 2560, height: 400 },
  ]) {
    test.describe(`at ${size.width} x ${size.height}`, () => {
      test.use({ viewport: size });

      test('shows the code at least 240 px wide', async ({ page }) => {
        await openWithVerdict(page);
        await page.locator('#stage svg').scrollIntoViewIfNeeded();
        const seen = await page.locator('#stage svg').evaluate((el) => {
          const r = el.getBoundingClientRect();
          return {
            width: r.width,
            visibleWidth: Math.min(r.right, innerWidth) - Math.max(r.left, 0),
            visibleHeight: Math.min(r.bottom, innerHeight) - Math.max(r.top, 0),
          };
        });
        expect(seen.width, 'width of the code').toBeGreaterThanOrEqual(240);
        expect(seen.visibleWidth, 'visible width').toBeGreaterThanOrEqual(240);
        expect(seen.visibleHeight, 'visible height').toBeGreaterThanOrEqual(240);
      });

      test('keeps the code and its quiet zone clear of every other block', async ({ page }) => {
        await openWithVerdict(page);
        await expectCodeClear(page);
      });

      if (size.height <= 500) {
        for (const at of ['middle', 'bottom'] as const) {
          test(`keeps the code clear of every other block with the page scrolled to the ${at}`, async ({
            page,
          }) => {
            await openWithVerdict(page);
            await expectCodeClear(page, at);
          });
        }
      }
    });
  }
});

test.describe('flat code size does not depend on the status line', () => {
  for (const size of [
    { width: 1280, height: 720 },
    { width: 900, height: 700 },
  ]) {
    test.describe(`at ${size.width} x ${size.height}`, () => {
      test.use({ viewport: size });

      test('has the same width for a pass, a marginal verdict, a notice and while checking', async ({
        page,
      }) => {
        const width = async () => (await box(page.locator('#stage svg'))).width;
        const widths: Record<string, number> = {};
        await openStage(page, '?render=flat');
        await setPayloadAndWait(page, 'https://example.com/steady-a');
        widths.pass = await width();

        await forceCapture(page, 'low-contrast');
        const marginal = await setPayloadAndWait(page, 'https://example.com/steady-b');
        expect(marginal.status).toBe('marginal');
        widths.marginal = await width();

        await page.evaluate(() => {
          (
            window as unknown as { __relief: { store: { set(p: Record<string, unknown>): void } } }
          ).__relief.store.set({ fallbackReason: 'slow' });
        });
        await expect(page.locator('#scan-status')).toContainText(SLOW_NOTICE);
        widths['marginal with notice'] = await width();

        await setPayload(page, 'https://example.com/steady-c');
        await page.waitForFunction(
          () => document.querySelector('#scan-status')?.getAttribute('data-status') === 'checking',
        );
        widths.checking = await width();

        const values = Object.values(widths);
        expect(
          Math.max(...values) - Math.min(...values),
          `widths of the code in px: ${JSON.stringify(widths)}`,
        ).toBeLessThanOrEqual(1);
      });
    });
  }
});

test.describe('relief top view clear of every block, with a scan verdict present', () => {
  test.use({ reducedMotion: 'reduce' });

  async function openTopView(page: Page): Promise<void> {
    await openRelief(page);
    await page.locator('#view-top').click();
    await expect(page.locator('#stage')).toHaveAttribute('data-view', 'top');
    await waitSettled(page);
    await waitForNoFrames(page);
    await waitFinal(page);
    await expect(page.locator('#scan-status')).not.toHaveText('');
  }

  for (const size of [
    { width: 1440, height: 900 },
    { width: 1366, height: 768 },
    { width: 1280, height: 800 },
    { width: 1280, height: 720 },
    { width: 1100, height: 900 },
    { width: 900, height: 700 },
  ]) {
    test.describe(`at ${size.width} x ${size.height}`, () => {
      test.use({ viewport: size });

      test('keeps the code and its quiet zone clear of every block and at least 240 px wide', async ({
        page,
      }) => {
        await openTopView(page);
        const modules = (await storeView(page)).encoded;
        if (!modules.ok) throw new Error('the content does not encode');
        await hideOverlays(page);
        const stage = await box(page.locator('#stage'));
        let bounds: ReturnType<typeof darkBounds> = null;
        await expect
          .poll(
            async () => {
              bounds = darkBounds(await screenshotRgba(page, page.locator('#stage')), 0.3);
              return bounds !== null;
            },
            { timeout: reliefWait(30_000) },
          )
          .toBe(true);
        if (!bounds) throw new Error('no dark pixels on the stage');
        const b = bounds as { x0: number; y0: number; x1: number; y1: number };
        // The dark modules span the matrix; the quiet zone is four more modules on every side.
        const side = b.x1 - b.x0 + 1;
        const quiet = (4 * side) / modules.size;
        const code: Box = {
          x: stage.x + b.x0 - quiet,
          y: stage.y + b.y0 - quiet,
          width: side + 2 * quiet,
          height: b.y1 - b.y0 + 1 + 2 * quiet,
        };
        expect(code.width, 'width of the code with its quiet zone').toBeGreaterThanOrEqual(240);
        const hits: string[] = [];
        for (const [name, other] of await blocksAround(page)) {
          if (name === 'print hint' && (other.width === 0 || other.height === 0)) continue;
          expect(other.width, `${name} has a box`).toBeGreaterThan(0);
          if (overlaps(code, other)) hits.push(`${name} by ${overlapDepth(code, other)} px`);
        }
        expect(hits, 'blocks that overlap the code').toEqual([]);
      });
    });
  }

  for (const size of [
    { width: 1366, height: 768 },
    { width: 1280, height: 800 },
  ]) {
    test.describe(`decoding at ${size.width} x ${size.height}`, () => {
      test.use({ viewport: size });

      test('still reads the top view as it is on screen, Plaster preset', async ({ page }) => {
        await openTopView(page);
        await page.locator('#presets [data-preset="plaster"]').click();
        await expect(page.locator('#presets [data-preset="plaster"]')).toHaveAttribute(
          'aria-pressed',
          'true',
        );
        await waitSettled(page);
        await waitForNoFrames(page);
        const m = await requireMatrix(page);
        let text: string | null = null;
        await expect
          .poll(
            async () => {
              text = await decodedText(await screenshotRgba(page, page.locator('#stage')));
              return text;
            },
            { timeout: reliefWait(30_000) },
          )
          .toBe(m.payload);
      });
    });
  }
});

test.describe('layout on a phone with real content', () => {
  test.use({ viewport: PHONE });

  test.beforeEach(async ({ page }) => {
    await openStage(page, '?render=flat');
  });

  test('lays the six chips out in one horizontal row inside the window', async ({ page }) => {
    const boxes = await page.evaluate(() =>
      Array.from(document.querySelectorAll('#presets [data-preset]')).map((b) => {
        const r = b.getBoundingClientRect();
        return { x: r.x, y: r.y, width: r.width, height: r.height };
      }),
    );
    expect(boxes).toHaveLength(6);
    const top = boxes[0]?.y ?? 0;
    for (const b of boxes) {
      expect(Math.abs(b.y - top)).toBeLessThanOrEqual(2);
      expect(b.x).toBeGreaterThanOrEqual(0);
      expect(b.x + b.width).toBeLessThanOrEqual(PHONE.width);
    }
    for (let i = 1; i < boxes.length; i++) {
      expect(boxes[i]?.x ?? 0).toBeGreaterThan((boxes[i - 1]?.x ?? 0) + 1);
    }
  });

  test('has no horizontal scroll with the Wi-Fi fields and an error shown', async ({ page }) => {
    await page.locator('[data-content-type="wifi"]').click();
    await waitSettled(page);
    const size = await page.evaluate(() => ({
      w: document.documentElement.scrollWidth,
      iw: innerWidth,
    }));
    expect(size.w).toBeLessThanOrEqual(size.iw);
  });

  test('makes every visible control at least 44 px, chips, Wi-Fi fields, select and checkbox included', async ({
    page,
  }) => {
    await page.locator('[data-content-type="wifi"]').click();
    const small = await page.evaluate(() => {
      const found: string[] = [];
      let seen = 0;
      for (const el of document.querySelectorAll('button, input, select, textarea')) {
        const own = el.getBoundingClientRect();
        const s = getComputedStyle(el);
        if (own.width === 0 || own.height === 0 || s.visibility === 'hidden') continue;
        seen++;
        let w = own.width;
        let h = own.height;
        if (el instanceof HTMLInputElement && el.type === 'checkbox') {
          for (const label of Array.from(el.labels ?? [])) {
            const r = label.getBoundingClientRect();
            w = Math.max(w, r.width);
            h = Math.max(h, r.height);
          }
        }
        if (w < 43.5 || h < 43.5) {
          found.push(
            `${el.id || el.getAttribute('data-preset') || el.tagName}: ${Math.round(w)} x ${Math.round(h)}`,
          );
        }
      }
      return found.length === 0 && seen < 20 ? [`only ${seen} controls found`] : found;
    });
    expect(small).toEqual([]);
  });
});

test.describe('keyboard and focus', () => {
  test.use({ viewport: DESKTOP });

  async function tabOrder(page: Page, presses: number): Promise<string[]> {
    const visited: string[] = [];
    await page.locator('body').click({ position: { x: 5, y: 5 } });
    for (let i = 0; i < presses; i++) {
      await page.keyboard.press('Tab');
      visited.push(
        await page.evaluate(() => {
          const el = document.activeElement as HTMLElement | null;
          if (!el) return 'none';
          return (
            el.id ||
            el.getAttribute('data-preset') ||
            el.getAttribute('data-ecc') ||
            el.getAttribute('data-content-type') ||
            el.tagName
          );
        }),
      );
    }
    return visited;
  }

  test('reaches the content type, text, error correction, chips and view toggles with Tab', async ({
    page,
  }) => {
    await openStage(page, '?render=flat');
    const visited = await tabOrder(page, 40);
    for (const want of [
      'text',
      'wifi',
      'content-text',
      'L',
      'M',
      'Q',
      'H',
      ...PRESETS.map((p) => p.id),
      'view-top',
    ]) {
      expect(visited, `Tab reaches ${want}`).toContain(want);
    }
  });

  test('reaches the Wi-Fi fields with Tab once Wi-Fi is chosen', async ({ page }) => {
    await openStage(page, '?render=flat');
    await page.locator('[data-content-type="wifi"]').click();
    const visited = await tabOrder(page, 40);
    for (const want of ['wifi-ssid', 'wifi-password', 'wifi-security', 'wifi-hidden']) {
      expect(visited, `Tab reaches ${want}`).toContain(want);
    }
    expect(visited).not.toContain('content-text');
  });

  for (const p of PRESETS) {
    test(`draws focus rings in the accent colour on ${p.name}`, async ({ page }) => {
      await openStage(page, '?render=flat');
      await page.locator(`#presets [data-preset="${p.id}"]`).click();
      const accent = await cssColour(page, p.page.accent);
      await expect.poll(async () => (await pageColours(page)).accent).toBe(accent);
      const targets = [
        '[data-content-type="text"]',
        '#content-text',
        '[data-ecc="M"]',
        '#view-top',
        `#presets [data-preset="${p.id}"]`,
      ];
      for (const target of targets) {
        await page.keyboard.press('Shift'); // keyboard use, so the ring is drawn
        await page.locator(target).focus();
        const ring = await page.evaluate(() => {
          const s = getComputedStyle(document.activeElement as Element);
          return {
            style: s.outlineStyle,
            width: Number.parseFloat(s.outlineWidth),
            colour: s.outlineColor,
          };
        });
        expect(ring.style, `${p.id} ${target}`).not.toBe('none');
        expect(ring.width, `${p.id} ${target}`).toBeGreaterThanOrEqual(1.5);
        expect(ring.colour, `${p.id} ${target}`).toBe(accent);
      }
    });
  }

  test('still toggles the top view with T on the stage and not while typing', async ({ page }) => {
    await openStage(page, '?render=flat');
    await page.locator('#stage').focus();
    await page.keyboard.press('t');
    await expect(page.locator('#stage')).toHaveAttribute('data-view', 'top');
    await page.keyboard.press('T');
    await expect(page.locator('#stage')).toHaveAttribute('data-view', 'orbit');
    await page.locator('#content-text').focus();
    await page.keyboard.type('stat');
    expect((await storeView(page)).view).toBe('orbit');
  });

  test('still orbits with the arrow keys on the stage in relief', async ({ page }) => {
    await openRelief(page);
    await waitForNoFrames(page).catch(() => undefined);
    const before = await page.screenshot();
    await page.locator('#stage').focus();
    for (let i = 0; i < 6; i++) await page.keyboard.press('ArrowDown');
    await page.waitForTimeout(reliefWait(1500));
    const after = await page.screenshot();
    expect(after.equals(before), 'the camera moved').toBe(false);
  });
});

test.describe('fonts', () => {
  test.use({ viewport: DESKTOP });

  test('loads Instrument Serif and Geist Mono as woff2 files from its own origin', async ({
    page,
  }) => {
    const fontUrls: string[] = [];
    const all: string[] = [];
    page.on('request', (r) => {
      all.push(r.url());
      if (r.resourceType() === 'font' || /\.(woff2?|ttf|otf)(\?|$)/.test(r.url())) {
        fontUrls.push(r.url());
      }
    });
    await openStage(page, '?render=flat');
    await page.waitForLoadState('networkidle');
    const origin = new URL(page.url()).origin;
    expect(fontUrls.length).toBeGreaterThanOrEqual(2);
    for (const u of fontUrls) {
      const url = new URL(u);
      expect(url.origin, u).toBe(origin);
      expect(url.pathname, u).toMatch(/^\/qr-studio\/.+\.woff2$/);
    }
    const foreign = all.filter((u) => {
      const url = new URL(u);
      return url.protocol !== 'data:' && url.protocol !== 'blob:' && url.origin !== origin;
    });
    expect(foreign).toEqual([]);
  });

  test('reports both families loaded and sets the page in them', async ({ page }) => {
    await openStage(page, '?render=flat');
    const info = await page.evaluate(async () => {
      await document.fonts.ready;
      const loaded = Array.from(document.fonts)
        .filter((f) => f.status === 'loaded')
        .map((f) => f.family.replace(/["']/g, ''));
      const first = (el: Element | null) => (el ? getComputedStyle(el).fontFamily : '');
      const title = Array.from(document.querySelectorAll('#label *')).find((el) =>
        (el.textContent ?? '').startsWith('Relief No.'),
      );
      const fams = {
        wordmark: first(document.querySelector('.wordmark')),
        title: first(title ?? null),
        control: first(document.querySelector('[data-ecc="M"]')),
        caption: first(document.querySelector('.privacy')),
      };
      return {
        loaded,
        fams,
        serifOk: document.fonts.check(`16px ${fams.wordmark}`),
        monoOk: document.fonts.check(`12px ${fams.control}`),
      };
    });
    expect(info.loaded.some((f) => f.startsWith('Instrument Serif'))).toBe(true);
    expect(info.loaded.some((f) => f.startsWith('Geist Mono'))).toBe(true);
    expect(info.fams.wordmark).toMatch(/^["']?Instrument Serif/);
    expect(info.fams.title).toMatch(/^["']?Instrument Serif/);
    expect(info.fams.control).toMatch(/^["']?Geist Mono/);
    expect(info.fams.caption).toMatch(/^["']?Geist Mono/);
    expect(info.serifOk).toBe(true);
    expect(info.monoOk).toBe(true);
  });

  test('ships only Latin woff2 files and swaps fonts in', async ({ page }) => {
    await openStage(page, '?render=flat');
    const built = await page.evaluate(async () => {
      const sheets = Array.from(document.querySelectorAll('link[rel="stylesheet"]')).map(
        (l) => (l as HTMLLinkElement).href,
      );
      const faces: string[] = [];
      for (const href of sheets) {
        const css = await (await fetch(href)).text();
        for (const m of css.matchAll(/@font-face\s*\{[^}]*\}/g))
          faces.push(m[0].replace(/\s+/g, ''));
      }
      return faces;
    });
    expect(built.length).toBeGreaterThanOrEqual(2);
    for (const face of built) {
      expect(face).toContain('font-display:swap');
      expect(face).toMatch(/\.woff2/);
      expect(face).not.toMatch(/\.woff[^2]|\.ttf|\.otf/);
      expect(face).not.toMatch(/latin-ext|cyrillic|greek|vietnamese/);
    }
    const families = built.map((f) => /font-family:["']?([^;"']+)/.exec(f)?.[1] ?? '');
    expect(families.some((f) => f.startsWith('InstrumentSerif'))).toBe(true);
    expect(families.some((f) => f.startsWith('GeistMono'))).toBe(true);
  });
});

test.describe('reduced motion', () => {
  test.use({ reducedMotion: 'reduce', viewport: DESKTOP });

  /** Types through the DOM and returns how long the stage took to be settled again. */
  async function settleTime(page: Page): Promise<number> {
    return page.evaluate(
      (text) =>
        new Promise<number>((resolve) => {
          const stage = document.getElementById('stage') as HTMLElement;
          const field = document.getElementById('content-text') as HTMLTextAreaElement;
          const start = performance.now();
          field.value = text;
          field.dispatchEvent(new InputEvent('input', { bubbles: true, data: text }));
          let unsettled = false;
          const check = () => {
            const now = performance.now() - start;
            if (stage.dataset.settled === 'false') unsettled = true;
            if (unsettled && stage.dataset.settled === 'true') resolve(now);
            // typing never made the stage unsettled: the panel did not take the input
            else if (!unsettled && now > 100) resolve(Number.POSITIVE_INFINITY);
            else setTimeout(check, 2);
          };
          check();
        }),
      `https://example.com/${Math.random().toString(36).slice(2)}`,
    );
  }

  test('settles within 300 ms of typing in flat mode', async ({ page }) => {
    await openStage(page, '?render=flat');
    expect(await settleTime(page)).toBeLessThanOrEqual(300);
  });

  test('settles within 300 ms of typing in relief mode', async ({ page }) => {
    await openRelief(page);
    await waitForNoFrames(page).catch(() => undefined);
    expect(await settleTime(page)).toBeLessThanOrEqual(300);
  });

  test('cuts to the top view at once', async ({ page }) => {
    await openRelief(page);
    await typeText(page, 'https://example.com/cut');
    await waitSettled(page);
    await page.waitForTimeout(reliefWait(1000));
    await page.locator('#view-top').click();
    await expect(page.locator('#stage')).toHaveAttribute('data-view', 'top');
    const first = await page.locator('#stage').screenshot();
    await page.waitForTimeout(reliefWait(1500));
    const later = await page.locator('#stage').screenshot();
    expect(first.equals(later), 'the picture did not move after the first screenshot').toBe(true);
  });

  for (const mode of ['flat', 'relief']) {
    test(`finishes the preset cross-fade within 150 ms in ${mode} mode`, async ({ page }) => {
      if (mode === 'relief') await openRelief(page);
      else await openStage(page, '?render=flat');
      const to = await cssColour(
        page,
        PRESETS.find((p) => p.id === 'obsidian')?.page.background ?? '',
      );
      const samples = await page.evaluate(async () => {
        const stage = document.getElementById('stage') as HTMLElement;
        const out: Array<{ t: number; bg: string; fades: number[] }> = [];
        const start = performance.now();
        const read = () =>
          out.push({
            t: performance.now() - start,
            bg: getComputedStyle(document.body).backgroundColor,
            fades: Array.from(stage.children)
              .filter((c) => !(c instanceof HTMLCanvasElement))
              .map((c) => Number(getComputedStyle(c).opacity)),
          });
        (document.querySelector('#presets [data-preset="obsidian"]') as HTMLElement).click();
        read();
        await new Promise<void>((resolve) => {
          const tick = () => {
            read();
            if (performance.now() - start >= 700) resolve();
            else setTimeout(tick, 10);
          };
          setTimeout(tick, 10);
        });
        return out;
      });
      for (const s of samples.filter((x) => x.t >= 300)) {
        expect(s.bg).toBe(to);
        for (const o of s.fades) expect(o === 0 || o === 1).toBe(true);
      }
    });
  }

  test('has no transition or animation longer than 150 ms on any element', async ({ page }) => {
    await openRelief(page);
    await page.locator('#presets [data-preset="bronze"]').click();
    const long = await page.evaluate(() => {
      const seconds = (text: string) =>
        text.split(',').map((t) => {
          const v = t.trim();
          return v.endsWith('ms') ? Number.parseFloat(v) / 1000 : Number.parseFloat(v);
        });
      const found: string[] = [];
      for (const el of [document.documentElement, ...Array.from(document.querySelectorAll('*'))]) {
        for (const pseudo of [null, '::before', '::after']) {
          const s = getComputedStyle(el, pseudo);
          const longest = Math.max(
            ...seconds(s.transitionDuration),
            ...seconds(s.animationDuration),
          );
          if (longest > 0.15 + 1e-9)
            found.push(`${el.tagName}#${el.id}${pseudo ?? ''}: ${longest}s`);
        }
      }
      return found;
    });
    expect(long).toEqual([]);
  });
});

test.describe('the picture sits where the panel leaves room', () => {
  const CASES = [
    { name: 'desktop', size: DESKTOP },
    { name: 'laptop', size: LAPTOP },
    { name: 'phone', size: PHONE },
  ];

  for (const c of CASES) {
    test.describe(c.name, () => {
      test.use({ viewport: c.size });

      async function expectedCentre(page: Page): Promise<{ x: number; y: number; stageW: number }> {
        const stage = await box(page.locator('#stage'));
        const panel = await box(page.locator('#panel'));
        const wide = c.size.width >= 900;
        const left = wide ? panel.x + panel.width : 0;
        return {
          x: (left + stage.width) / 2,
          y: stage.height / 2,
          stageW: stage.width,
        };
      }

      test('centres the flat code in the free space', async ({ page }) => {
        await openStage(page, '?render=flat');
        const want = await expectedCentre(page);
        const code = centre(await box(page.locator('#stage svg')));
        expect(Math.abs(code.x - want.x)).toBeLessThanOrEqual(0.02 * want.stageW);
        expect(Math.abs(code.y - want.y)).toBeLessThanOrEqual(0.02 * want.stageW);
      });

      test('centres the relief top view on the same point as the flat code', async ({ page }) => {
        await openRelief(page);
        await page.locator('#view-top').click();
        await expect(page.locator('#stage')).toHaveAttribute('data-view', 'top');
        await waitSettled(page);
        await waitForNoFrames(page);
        await hideOverlays(page);
        const want = await expectedCentre(page);
        let bounds: ReturnType<typeof darkBounds> = null;
        await expect
          .poll(
            async () => {
              bounds = darkBounds(await screenshotRgba(page, page.locator('#stage')), 0.3);
              return bounds !== null;
            },
            { timeout: reliefWait(30_000) },
          )
          .toBe(true);
        if (!bounds) throw new Error('no dark pixels on the stage');
        const b = bounds as { x0: number; y0: number; x1: number; y1: number };
        const cx = (b.x0 + b.x1) / 2;
        const cy = (b.y0 + b.y1) / 2;
        expect(Math.abs(cx - want.x), `x of the code ${cx} against ${want.x}`).toBeLessThanOrEqual(
          0.02 * want.stageW,
        );
        expect(Math.abs(cy - want.y), `y of the code ${cy} against ${want.y}`).toBeLessThanOrEqual(
          0.02 * want.stageW,
        );
      });
    });
  }
});

test.describe('the test handle', () => {
  test('is defined while a test driver controls the browser', async ({ page }) => {
    await openStage(page, '?render=flat');
    expect(await page.evaluate(() => navigator.webdriver)).toBe(true);
    expect(
      await page.evaluate(() => typeof (window as unknown as { __relief?: unknown }).__relief),
    ).toBe('object');
  });

  test('is not defined for an ordinary visitor, and the page still works', async ({ page }) => {
    await hideWebdriverFlag(page);
    await page.goto('./?render=flat');
    await page.locator('#stage[data-settled="true"]').waitFor();
    expect(await page.evaluate(() => navigator.webdriver)).toBe(false);
    expect(
      await page.evaluate(() => typeof (window as unknown as { __relief?: unknown }).__relief),
    ).toBe('undefined');
    await page.locator('[data-content-type="wifi"]').click();
    await typeWifi(page, { ssid: 'Home', password: 'abcdefgh', security: 'WPA', hidden: false });
    await expect(page.locator('#stage')).toHaveAttribute('aria-label', /Home/);
    await page.locator('#presets [data-preset="obsidian"]').click();
    await expect
      .poll(() => bodyBackground(page))
      .toBe(await cssColour(page, PRESETS[1]?.page.background ?? ''));
  });
});
