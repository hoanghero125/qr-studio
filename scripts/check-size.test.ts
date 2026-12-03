import { describe, expect, it } from 'vitest';
import { BUDGETS, findViolations } from './check-size.mjs';

describe('findViolations', () => {
  it('reports nothing when every file is within its budget', () => {
    const files = [
      { name: 'index-abc123.js', gzipBytes: 1000 },
      { name: 'index-abc123.css', gzipBytes: 500 },
    ];
    expect(findViolations(files, BUDGETS)).toEqual([]);
  });

  it('reports the entry script when it exceeds 45 KB gzipped', () => {
    const files = [{ name: 'index-abc123.js', gzipBytes: 45 * 1024 + 1 }];
    const violations = findViolations(files, BUDGETS);
    expect(violations).toHaveLength(1);
    expect(violations[0]).toContain('index-abc123.js');
  });

  it('reports the stylesheet when it exceeds 12 KB gzipped', () => {
    const files = [{ name: 'index-abc123.css', gzipBytes: 12 * 1024 + 1 }];
    expect(findViolations(files, BUDGETS)).toHaveLength(1);
  });

  it('reports the initial total when it exceeds 130 KB gzipped', () => {
    const files = [
      { name: 'index-abc123.js', gzipBytes: 45 * 1024 },
      { name: 'index-abc123.css', gzipBytes: 12 * 1024 },
      { name: 'font-a.woff2', gzipBytes: 35 * 1024 },
      { name: 'font-b.woff2', gzipBytes: 35 * 1024 },
      { name: 'extra.woff2', gzipBytes: 4 * 1024 },
    ];
    const violations = findViolations(files, BUDGETS);
    expect(violations.some((v) => v.includes('total'))).toBe(true);
  });

  it('passes when fonts total under 70 KB gzipped', () => {
    const files = [
      { name: 'a.woff2', gzipBytes: 30 * 1024 },
      { name: 'b.woff2', gzipBytes: 30 * 1024 },
    ];
    expect(findViolations(files, BUDGETS)).toEqual([]);
  });

  it('reports fonts when they total over 70 KB gzipped', () => {
    const files = [
      { name: 'a.woff2', gzipBytes: 35 * 1024 },
      { name: 'b.woff2', gzipBytes: 35 * 1024 + 1 },
    ];
    const violations = findViolations(files, BUDGETS);
    expect(violations.some((v) => v.startsWith('Fonts'))).toBe(true);
  });

  it('passes when a file is exactly at its limit', () => {
    const files = [
      { name: 'index-abc123.js', gzipBytes: 45 * 1024 },
      { name: 'index-abc123.css', gzipBytes: 12 * 1024 },
      { name: 'a.woff2', gzipBytes: 70 * 1024 },
    ];
    expect(findViolations(files, BUDGETS)).toEqual([]);
  });
});
