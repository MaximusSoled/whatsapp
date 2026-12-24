import type { NextConfig } from 'next';

const internalApiUrl = process.env.INTERNAL_API_URL || 'http://127.0.0.1:3333';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  output: 'standalone',
  poweredByHeader: false,
  async rewrites() {
    return [
      {
        source: '/api/:path*',
        destination: `${internalApiUrl}/api/:path*`,
      },
      {
        source: '/g/:path*',
        destination: `${internalApiUrl}/g/:path*`,
      },
    ];
  },
};

export default nextConfig;
