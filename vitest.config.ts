import { defineConfig } from 'vitest/config';
export default defineConfig({ test: { include: ['packages/core/src/**/*.test.ts'], coverage: { provider: 'v8', include: ['packages/core/src/**/*.ts'], exclude: ['**/*.test.ts'], thresholds: { statements: 80, branches: 80, functions: 80, lines: 80 } } } });
