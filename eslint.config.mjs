import { defineConfig, globalIgnores } from 'eslint/config';
import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTs from 'eslint-config-next/typescript';
export default defineConfig([...nextVitals, ...nextTs, { settings: { next: { rootDir: 'apps/web' } } }, globalIgnores(['**/.next/**', '**/node_modules/**', '**/next-env.d.ts', '**/database.types.ts', 'coverage/**', 'test-results/**', 'playwright-report/**', 'designs/**', '.local/**'])]);
