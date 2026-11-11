import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react()],
  server: { proxy: { '/api/': 'http://localhost:8011', '/openapi.json': 'http://localhost:8011', '/docs': 'http://localhost:8011' } },
  test: { environment: 'jsdom', setupFiles: './src/test-setup.ts', exclude: ['e2e/**', 'node_modules/**'] },
});