import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const KB = 1024;

/** Gzipped size budgets (docs/design.md section 11). */
const LIMITS = {
  entry: 45 * KB,
  css: 12 * KB,
  fonts: 70 * KB,
  total: 130 * KB,
  relief: 280 * KB,
  decoderJs: 20 * KB,
  decoderWasm: 430 * KB,
};

/**
 * The budget group of a file: what it is, and whether the page loads it at once.
 * @param {string} name
 * @param {Set<string>} initial
 */
export function groupOf(name, initial) {
  const loadedAtOnce = initial.has(name);
  if (name.endsWith('.css')) return 'css';
  if (name.endsWith('.woff2')) return 'fonts';
  if (name.endsWith('.wasm')) return 'decoder wasm';
  if (name.endsWith('.js')) {
    if (loadedAtOnce) return 'entry js';
    if (name.startsWith('relief')) return 'relief chunk';
    if (name.startsWith('decoder')) return 'decoder js';
    return 'no budget';
  }
  return 'other';
}

/**
 * @param {{ files: { name: string, gzipBytes: number }[], initial: string[] }} input
 *   `files` is every file in dist/assets; `initial` the names the built page loads at once.
 * @param {Partial<typeof LIMITS>} [overrides] budgets to use instead of the defaults
 * @returns {string[]} one message per broken budget
 */
export function checkSizes({ files, initial }, overrides = {}) {
  const limits = { ...LIMITS, ...overrides };
  const loaded = new Set(initial);
  const messages = [];
  const sums = { 'entry js': 0, css: 0, fonts: 0 };
  const over = (label, bytes, limit) =>
    messages.push(`${label}: ${bytes} B gzipped exceeds ${limit} B`);

  for (const f of files) {
    const group = groupOf(f.name, loaded);
    if (group in sums) sums[group] += f.gzipBytes;
    const single = {
      'relief chunk': limits.relief,
      'decoder js': limits.decoderJs,
      'decoder wasm': limits.decoderWasm,
    }[group];
    if (single !== undefined && f.gzipBytes > single) {
      over(`${group} ${f.name}`, f.gzipBytes, single);
    }
    if (group === 'no budget') messages.push(`${f.name} is a lazy script with no budget`);
  }
  if (sums['entry js'] > limits.entry) over('Entry JS', sums['entry js'], limits.entry);
  if (sums.css > limits.css) over('CSS', sums.css, limits.css);
  if (sums.fonts > limits.fonts) over('Fonts', sums.fonts, limits.fonts);
  const total = sums['entry js'] + sums.css + sums.fonts;
  if (total > limits.total) over('Initial total', total, limits.total);
  return messages;
}

/** File names under dist/ that index.html loads at once: the entry script, preloads, stylesheets. */
function initialFiles(html) {
  const names = [];
  const tag = /<(?:script|link)\b[^>]*>/g;
  for (const [element] of html.matchAll(tag)) {
    const isScript = element.startsWith('<script');
    const rel = /\brel="([^"]*)"/.exec(element)?.[1] ?? '';
    if (!isScript && rel !== 'modulepreload' && rel !== 'stylesheet') continue;
    const url = /\b(?:src|href)="([^"]*)"/.exec(element)?.[1];
    if (url) names.push(url.split('/').pop());
  }
  return names;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dir = 'dist/assets';
  const files = readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => ({ name: e.name, gzipBytes: gzipSync(readFileSync(join(dir, e.name))).length }));
  const initial = initialFiles(readFileSync('dist/index.html', 'utf8'));
  for (const f of files) {
    console.log(`${f.name}: ${f.gzipBytes} B gzipped (${groupOf(f.name, new Set(initial))})`);
  }
  const messages = checkSizes({ files, initial });
  if (messages.length > 0) {
    for (const m of messages) console.error(`Size budget broken: ${m}`);
    process.exit(1);
  }
  console.log('Size budgets met.');
}
