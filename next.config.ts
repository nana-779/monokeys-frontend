import type { NextConfig } from 'next'
import path from 'path'
import { fileURLToPath } from 'url'

const dirname = path.dirname(fileURLToPath(import.meta.url))
const publicOrigin = process.env.FIGMA_PUBLIC_URL
let allowedDevOrigins: string[] = []
if (publicOrigin) {
  try {
    allowedDevOrigins = [new URL(publicOrigin).host]
  } catch {
    // Ignore malformed optional preview origins.
  }
}

const apiOrigin = (() => {
  const raw = process.env.NEXT_PUBLIC_API_BASE_URL
  if (!raw) {
    return process.env.NODE_ENV !== 'production' ? 'http://localhost:8080' : null
  }
  try {
    return new URL(raw).origin
  } catch {
    return null
  }
})()

// Always retain the production API origin in CSP even if build/runtime env omits NEXT_PUBLIC_API_BASE_URL.
const connectSources = Array.from(
  new Set([
    "'self'",
    'https://api.monokeys.xyz',
    ...(apiOrigin ? [apiOrigin] : []),
    'https://*.tosspayments.com',
  ]),
).join(' ')

const securityHeaders = [
  {
    key: 'X-Frame-Options',
    value: 'SAMEORIGIN',
  },
  {
    key: 'X-Content-Type-Options',
    value: 'nosniff',
  },
  {
    key: 'Referrer-Policy',
    value: 'strict-origin-when-cross-origin',
  },
  {
    key: 'Permissions-Policy',
    value: 'camera=(), microphone=(), geolocation=()',
  },
  {
    key: 'Content-Security-Policy',
    value: "object-src 'none'; base-uri 'self'; frame-ancestors 'self'",
  },
  {
    key: 'Content-Security-Policy-Report-Only',
    value: [
      "default-src 'self'",
      "script-src 'self' https://js.tosspayments.com https://t1.kakaocdn.net",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob: https://monokeys-uploads-2026.s3.ap-northeast-2.amazonaws.com https://images.unsplash.com",
      "font-src 'self' data:",
      `connect-src ${connectSources}`,
      "frame-src 'self' https://*.tosspayments.com https://toss.im https://*.toss.im https://postcode.map.kakao.com",
      "object-src 'none'",
      "base-uri 'self'",
      "frame-ancestors 'self'",
    ].join('; '),
  },
]

const nextConfig: NextConfig = {
  poweredByHeader: false,
  htmlLimitedBots: /.*/,
  turbopack: { root: path.resolve(dirname) },
  output: 'standalone',
  images: {
    formats: ['image/avif', 'image/webp'],
    dangerouslyAllowLocalIP: process.env.NODE_ENV !== 'production',
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'monokeys-uploads-2026.s3.ap-northeast-2.amazonaws.com',
        pathname: '/uploads/products/**',
        search: '',
      },
      {
        protocol: 'https',
        hostname: 'images.unsplash.com',
        pathname: '/**',
      },
      {
        protocol: 'https',
        hostname: 'api.monokeys.xyz',
        pathname: '/uploads/**',
      },
      ...(process.env.NODE_ENV !== 'production'
        ? [
            {
              protocol: 'http' as const,
              hostname: 'localhost',
              port: '8080',
              pathname: '/uploads/**',
            },
            {
              protocol: 'http' as const,
              hostname: '127.0.0.1',
              port: '8080',
              pathname: '/uploads/**',
            },
          ]
        : []),
    ],
  },
  allowedDevOrigins,
  env: {
    NEXT_PUBLIC_SITE_URL: process.env.FIGMA_PUBLIC_URL || 'http://localhost:3000',
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: securityHeaders,
      },
    ]
  },
}

export default nextConfig
