import {defineConfig} from 'vitest/config';
export default defineConfig({test:{include:['tests/ollama/**/*.test.ts'],testTimeout:90000}});
