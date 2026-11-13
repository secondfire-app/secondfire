import type { NextConfig } from 'next';
const config: NextConfig = { transpilePackages: ['@koala/core', '@koala/db', '@koala/models', '@koala/documents'], serverExternalPackages: ['pdfjs-dist'], experimental: {serverActions:{bodySizeLimit:'11mb'}}, poweredByHeader: false, agentRules: false, devIndicators: false };
export default config;
