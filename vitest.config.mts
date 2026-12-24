import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

/**
 * The site had no tests at all.
 *
 * Node environment, not jsdom: what is worth guarding here is not
 * how a component paints. It is the things that go quietly wrong on
 * a marketing site and nobody notices for months, because nothing
 * crashes and no page looks broken.
 *
 * The pricing page is the case in point. It called an endpoint that
 * needed a login, got 401 on every visit, swallowed the error by
 * design, and rendered "Live pricing unavailable" to every visitor
 * for as long as it had been live. A build that passes, a page that
 * renders, no prices on it.
 */
export default defineConfig({
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'tests/**/*.test.ts'],
  },
});
