import type { NextConfig } from 'next';
const config: NextConfig = { transpilePackages: ['@koala/core', '@koala/db', '@koala/models', '@koala/documents', '@koala/responses'], serverExternalPackages: ['pdfjs-dist'], outputFileTracingIncludes: {'/*': ['../../packages/documents/src/pdf-worker.mjs', '../../packages/documents/package.json', '../../node_modules/.pnpm/pdfjs-dist@*/node_modules/pdfjs-dist/**/*']}, experimental: {serverActions:{bodySizeLimit:'11mb'}}, poweredByHeader: false, agentRules: false, devIndicators: false };
export default config;
