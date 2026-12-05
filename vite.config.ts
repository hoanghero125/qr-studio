import { defineConfig } from 'vitest/config';

export default defineConfig({
  base: '/qr-studio/',
  build: {
    rollupOptions: {
      output: {
        // The relief code is one lazy chunk; its name tells the size check which budget applies.
        chunkFileNames: (chunk) =>
          chunk.facadeModuleId?.includes('/src/render/relief/')
            ? 'assets/relief-[hash].js'
            : 'assets/[name]-[hash].js',
      },
    },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'scripts/**/*.test.ts'],
  },
});
