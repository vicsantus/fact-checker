import { defineConfig } from 'vitest/config';
import { WxtVitest } from 'wxt/testing/vitest-plugin';

// Gives tests WXT's auto-imports and an in-memory fake `browser`.
export default defineConfig({ plugins: [WxtVitest()] });
