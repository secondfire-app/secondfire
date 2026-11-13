import type { NextConfig } from 'next';
const config: NextConfig = { transpilePackages: ['@koala/core', '@koala/db'], poweredByHeader: false, agentRules: false };
export default config;
