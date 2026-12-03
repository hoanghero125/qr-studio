import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const KB = 1024;

/** Gzipped size budgets of the initial load (docs/design.md section 11). */
export const BUDGETS = [
  { label: 'Entry JS', match: /\.js$/, maxGzipBytes: 45 * KB },
  { label: 'CSS', match: /\.css$/, maxGzipBytes: 12 * KB },
  { label: 'Fonts', match: /\.woff2$/, maxGzipBytes: 70 * KB, sum: true },
];
export const TOTAL_BUDGET_BYTES = 130 * KB;

/**
 * @param {{ name: string, gzipBytes: number }[]} files
 * @param {{ label: string, match: RegExp, maxGzipBytes: number, sum?: boolean }[]} budgets
 * @returns {string[]} one message per broken budget
 */
export function findViolations(files, budgets) {
  const violations = [];
  for (const budget of budgets) {
    const matching = files.filter((f) => budget.match.test(f.name));
    if (budget.sum) {
      const total = matching.reduce((n, f) => n + f.gzipBytes, 0);
      if (total > budget.maxGzipBytes) {
        violations.push(`${budget.label}: ${total} B gzipped exceeds ${budget.maxGzipBytes} B`);
      }
      continue;
    }
    for (const f of matching) {
      if (f.gzipBytes > budget.maxGzipBytes) {
        violations.push(
          `${budget.label}: ${f.name} is ${f.gzipBytes} B gzipped, exceeds ${budget.maxGzipBytes} B`,
        );
      }
    }
  }
  const total = files.reduce((n, f) => n + f.gzipBytes, 0);
  if (total > TOTAL_BUDGET_BYTES) {
    violations.push(`Initial total: ${total} B gzipped exceeds ${TOTAL_BUDGET_BYTES} B`);
  }
  return violations;
}

function measureDist(dir) {
  return readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => ({ name: e.name, gzipBytes: gzipSync(readFileSync(join(dir, e.name))).length }));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const files = measureDist('dist/assets');
  const violations = findViolations(files, BUDGETS);
  for (const f of files) console.log(`${f.name}: ${f.gzipBytes} B gzipped`);
  if (violations.length > 0) {
    for (const v of violations) console.error(`Size budget broken: ${v}`);
    process.exit(1);
  }
  console.log('Size budgets met.');
}
