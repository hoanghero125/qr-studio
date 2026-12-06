import { describe, expect, it } from 'vitest';
import { checkSizes } from './check-size.mjs';

const KB = 1024;

type File = { name: string; gzipBytes: number };

function file(name: string, kb: number): File {
  return { name, gzipBytes: Math.round(kb * KB) };
}

/** The files the page loads at once: the entry script, the stylesheet and a font. */
const INITIAL = ['index-a1.js', 'index-a1.css', 'serif-a1.woff2'];

function within(extra: File[] = []): File[] {
  return [file('index-a1.js', 30), file('index-a1.css', 8), file('serif-a1.woff2', 40), ...extra];
}

describe('checkSizes', () => {
  it('reports nothing when every budget is met', () => {
    const files = within([
      file('relief-b2.js', 200),
      file('decoder-c3.js', 10),
      file('reader-d4.wasm', 300),
    ]);
    expect(checkSizes({ files, initial: INITIAL })).toEqual([]);
  });

  it('reports nothing for no files', () => {
    expect(checkSizes({ files: [], initial: [] })).toEqual([]);
  });

  describe('entry JS, at most 45 KB for the sum of the initial scripts', () => {
    it('passes at exactly 45 KB', () => {
      const files = [file('index-a1.js', 45)];
      expect(checkSizes({ files, initial: ['index-a1.js'] })).toEqual([]);
    });

    it('reports one byte over', () => {
      const files = [{ name: 'index-a1.js', gzipBytes: 45 * KB + 1 }];
      expect(checkSizes({ files, initial: ['index-a1.js'] })).toHaveLength(1);
    });

    it('adds up several initial scripts', () => {
      const files = [file('index-a1.js', 30), file('vendor-a1.js', 16)];
      const initial = ['index-a1.js', 'vendor-a1.js'];
      expect(checkSizes({ files, initial })).toHaveLength(1);
      expect(
        checkSizes({ files: [file('index-a1.js', 30), file('vendor-a1.js', 15)], initial }),
      ).toEqual([]);
    });

    it('does not count scripts that load later', () => {
      const files = within([file('relief-b2.js', 150)]);
      expect(checkSizes({ files, initial: INITIAL })).toEqual([]);
    });
  });

  describe('CSS, at most 12 KB for the sum of the stylesheets', () => {
    it('passes at exactly 12 KB', () => {
      const files = [file('index-a1.css', 12)];
      expect(checkSizes({ files, initial: ['index-a1.css'] })).toEqual([]);
    });

    it('reports one byte over', () => {
      const files = [{ name: 'index-a1.css', gzipBytes: 12 * KB + 1 }];
      expect(checkSizes({ files, initial: ['index-a1.css'] })).toHaveLength(1);
    });

    it('adds up several stylesheets', () => {
      const files = [file('a.css', 7), file('b.css', 6)];
      expect(checkSizes({ files, initial: ['a.css', 'b.css'] })).toHaveLength(1);
    });
  });

  describe('fonts, at most 70 KB for the sum of the .woff2 files', () => {
    it('passes at exactly 70 KB', () => {
      const files = [file('a.woff2', 35), file('b.woff2', 35)];
      expect(checkSizes({ files, initial: ['a.woff2', 'b.woff2'] })).toEqual([]);
    });

    it('reports one byte over', () => {
      const files = [file('a.woff2', 35), { name: 'b.woff2', gzipBytes: 35 * KB + 1 }];
      expect(checkSizes({ files, initial: ['a.woff2', 'b.woff2'] })).toHaveLength(1);
    });
  });

  describe('initial total, at most 130 KB over the initial scripts, stylesheets and fonts', () => {
    it('passes with every part at its own limit', () => {
      const files = [file('index-a1.js', 45), file('index-a1.css', 12), file('a.woff2', 70)];
      expect(checkSizes({ files, initial: ['index-a1.js', 'index-a1.css', 'a.woff2'] })).toEqual(
        [],
      );
    });

    it('reports the initial total on its own when only a lowered total limit is broken', () => {
      // 30 + 8 + 40 = 78 KB: every part is within its own limit, the sum is over 70 KB
      const messages = checkSizes({ files: within(), initial: INITIAL }, { total: 70 * KB });
      expect(messages).toHaveLength(1);
      expect(messages[0]).toContain('Initial total');
    });

    it('keeps the other limits when only the total is overridden', () => {
      const files = [{ name: 'index-a1.js', gzipBytes: 45 * KB + 1 }];
      const messages = checkSizes({ files, initial: ['index-a1.js'] }, { total: 200 * KB });
      expect(messages).toHaveLength(1);
      expect(messages[0]).toContain('Entry JS');
    });

    it('does not count lazy files', () => {
      const files = within([
        file('relief-b2.js', 280),
        file('decoder-c3.js', 20),
        file('reader-d4.wasm', 430),
      ]);
      expect(checkSizes({ files, initial: INITIAL })).toEqual([]);
    });
  });

  describe('relief chunk, at most 280 KB', () => {
    it('passes at exactly 280 KB', () => {
      const files = within([file('relief-b2.js', 280)]);
      expect(checkSizes({ files, initial: INITIAL })).toEqual([]);
    });

    it('reports one byte over, naming the file', () => {
      const files = within([{ name: 'relief-b2.js', gzipBytes: 280 * KB + 1 }]);
      const messages = checkSizes({ files, initial: INITIAL });
      expect(messages).toHaveLength(1);
      expect(messages[0]).toContain('relief-b2.js');
    });
  });

  describe('decoder JS, at most 20 KB', () => {
    it('passes at exactly 20 KB', () => {
      const files = within([file('decoder-c3.js', 20)]);
      expect(checkSizes({ files, initial: INITIAL })).toEqual([]);
    });

    it('reports one byte over, naming the file', () => {
      const files = within([{ name: 'decoder-c3.js', gzipBytes: 20 * KB + 1 }]);
      const messages = checkSizes({ files, initial: INITIAL });
      expect(messages).toHaveLength(1);
      expect(messages[0]).toContain('decoder-c3.js');
    });
  });

  describe('decoder wasm, at most 430 KB', () => {
    it('passes at exactly 430 KB', () => {
      const files = within([file('reader-d4.wasm', 430)]);
      expect(checkSizes({ files, initial: INITIAL })).toEqual([]);
    });

    it('reports one byte over, naming the file', () => {
      const files = within([{ name: 'reader-d4.wasm', gzipBytes: 430 * KB + 1 }]);
      const messages = checkSizes({ files, initial: INITIAL });
      expect(messages).toHaveLength(1);
      expect(messages[0]).toContain('reader-d4.wasm');
    });
  });

  describe('lazy scripts without a budget', () => {
    it('reports a lazy script that is neither relief nor decoder, naming it', () => {
      const files = within([file('extra-e5.js', 1)]);
      const messages = checkSizes({ files, initial: INITIAL });
      expect(messages).toHaveLength(1);
      expect(messages[0]).toContain('extra-e5.js');
      expect(messages[0]).toMatch(/no budget/i);
    });

    it('does not report an initial script as unbudgeted', () => {
      const files = [file('index-a1.js', 10), file('vendor-a1.js', 10)];
      expect(checkSizes({ files, initial: ['index-a1.js', 'vendor-a1.js'] })).toEqual([]);
    });

    it('reports one message per unbudgeted script', () => {
      const files = within([file('extra-e5.js', 1), file('more-f6.js', 1)]);
      expect(checkSizes({ files, initial: INITIAL })).toHaveLength(2);
    });
  });

  describe('a large relief chunk', () => {
    const relief = file('relief-x.js', 150);

    it('breaks no budget while it loads later', () => {
      const files = within([relief]);
      expect(checkSizes({ files, initial: INITIAL })).toEqual([]);
    });

    it('breaks the entry budget when it is loaded at once', () => {
      const files = within([relief]);
      const messages = checkSizes({ files, initial: [...INITIAL, 'relief-x.js'] });
      expect(messages.length).toBeGreaterThanOrEqual(1);
    });
  });

  it('reports every broken budget, one message each', () => {
    const files = [
      { name: 'index-a1.js', gzipBytes: 46 * KB },
      { name: 'index-a1.css', gzipBytes: 13 * KB },
      { name: 'a.woff2', gzipBytes: 71 * KB },
      { name: 'relief-b2.js', gzipBytes: 281 * KB },
      { name: 'decoder-c3.js', gzipBytes: 21 * KB },
      { name: 'reader-d4.wasm', gzipBytes: 431 * KB },
    ];
    const messages = checkSizes({ files, initial: ['index-a1.js', 'index-a1.css', 'a.woff2'] });
    expect(messages.length).toBeGreaterThanOrEqual(6);
    expect(messages.every((m: string) => typeof m === 'string' && m.length > 0)).toBe(true);
  });
});
