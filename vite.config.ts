import { defineConfig } from 'vitest/config';

export default defineConfig({
  base: '/qr-studio/',
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'scripts/**/*.test.ts'],
  },
});
