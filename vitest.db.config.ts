import { defineConfig } from 'vitest/config';
export default defineConfig({ test: { include: ['tests/db/**/*.test.ts'], fileParallelism: false, testTimeout: 20000, hookTimeout: 30000, coverage: {enabled:true, provider: 'v8', reportsDirectory: 'coverage/responses', include:['packages/responses/src/**/*.ts'], thresholds:{statements:80,branches:80,functions:80,lines:80}} } });
