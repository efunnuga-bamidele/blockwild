import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Relative paths so the same build works inside the Android app later.
  base: './',
  build: { target: 'es2022', chunkSizeWarningLimit: 1200 },
  test: { environment: 'node', include: ['tests/**/*.test.ts'] },
});
