import { expect, test } from '@playwright/test';
import { openStage, STAGE_SETTLED } from './helpers';
import { cwd, fs, readText, setPayloadAndWait } from './scanHelpers';

const ASSETS = `${cwd()}/dist/assets`;
const INDEX = `${cwd()}/dist/index.html`;

async function assetNames(): Promise<string[]> {
  return (await fs()).readdir(ASSETS);
}

/** The files index.html loads at once: scripts, preloads and stylesheets. */
async function initialNames(): Promise<string[]> {
  const html = await readText(INDEX);
  const names: string[] = [];
  for (const [tag] of html.matchAll(/<(?:script|link)\b[^>]*>/g)) {
    const url = /\b(?:src|href)="([^"]*)"/.exec(tag)?.[1];
    if (url) names.push(url.split('/').pop() ?? '');
  }
  return names;
}

test.describe('the decoder in the build', () => {
  test('is one lazy script and one wasm file', async () => {
    const names = await assetNames();
    expect(names.filter((n) => /^decoder-.+\.js$/.test(n))).toHaveLength(1);
    expect(names.filter((n) => n.endsWith('.wasm'))).toHaveLength(1);
  });

  test('is not loaded or preloaded by the page at once', async () => {
    const html = await readText(INDEX);
    expect(html).not.toMatch(/decoder-/);
    expect(html).not.toMatch(/\.wasm/);
  });

  test('has no shared chunk: every lazy script is the relief chunk or the decoder', async () => {
    const initial = new Set(await initialNames());
    const lazy = (await assetNames()).filter((n) => n.endsWith('.js') && !initial.has(n));
    expect(lazy.length).toBeGreaterThan(0);
    for (const name of lazy) expect(name, name).toMatch(/^(relief|decoder)-/);
  });

  test('keeps zxing out of every script that loads at once', async () => {
    const scripts = (await initialNames()).filter((n) => n.endsWith('.js'));
    expect(scripts.length).toBeGreaterThan(0);
    for (const name of scripts) {
      const code = await readText(`${ASSETS}/${name}`);
      expect(code, name).not.toMatch(/zxing/i);
    }
  });

  test('is fetched once from the site for the first check', async ({ page }) => {
    const requests: { url: string }[] = [];
    page.on('request', (r) => {
      const path = new URL(r.url()).pathname;
      if (/\/decoder-[^/]+\.js$/.test(path) || path.endsWith('.wasm')) {
        requests.push({ url: path });
      }
    });
    await page.goto('./?render=flat');
    await page.locator(STAGE_SETTLED).waitFor();
    await setPayloadAndWait(page, 'https://example.com/relief');
    const scripts = requests.filter((r) => r.url.endsWith('.js'));
    const wasm = requests.filter((r) => r.url.endsWith('.wasm'));
    expect(scripts).toHaveLength(1);
    expect(wasm).toHaveLength(1);
  });

  test('is not fetched again for later checks', async ({ page }) => {
    await openStage(page);
    await setPayloadAndWait(page, 'https://example.com/relief');
    const later: string[] = [];
    page.on('request', (r) => {
      const path = new URL(r.url()).pathname;
      if (/\/decoder-[^/]+\.js$/.test(path) || path.endsWith('.wasm')) later.push(path);
    });
    await setPayloadAndWait(page, 'https://example.com/again');
    expect(later).toEqual([]);
  });
});
