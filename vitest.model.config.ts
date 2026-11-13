import {defineConfig} from 'vitest/config';
export default defineConfig({test:{include:['tests/model/**/*.test.ts'],testTimeout:90000}});
