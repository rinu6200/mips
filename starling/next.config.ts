import type { NextConfig } from 'next'

const nextConfig: NextConfig = {
  // Force lucide-react to be bundled (not treated as an external ESM chunk)
  // This fixes "Failed to load chunk node_modules_lucide-react_*" with Turbopack
  transpilePackages: ['lucide-react'],

  // CHANGED: Use 'standalone' for SSR instead of 'export' for static
  // This enables server-side rendering and middleware
  output: 'standalone',

  // Image optimization (re-enabled for SSR)
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: '**.mips.com',
      },
    ],
  },

  // Environment variables for client-side
  env: {
    NEXT_PUBLIC_API_URL: process.env.NEXT_PUBLIC_API_URL || 'https://api.dev.starling.mips.com',
    JIRA_BROWSE_URL: process.env.JIRA_BROWSE_URL || process.env.NEXT_PUBLIC_JIRA_BROWSE_URL || '',
    NEXT_PUBLIC_JIRA_PROJECT_KEY: process.env.NEXT_PUBLIC_JIRA_PROJECT_KEY || process.env.JIRA_PROJECT_KEY || 'UN',
    NEXT_PUBLIC_IPDB_API_URL: process.env.NEXT_PUBLIC_IPDB_API_URL || process.env.IPDB_API_URL || '',
  },

  // Turbopack config for development only
  turbopack: {
    root: process.cwd(),
  },

  experimental: {
    // The /api/* rewrite proxy aborts after 30s by default while the backend keeps working;
    // eval request creation chains many Jira calls and can exceed that.
    proxyTimeout: 120_000,
  },

  webpack: (config, { isServer }) => {
    // Only apply fallbacks on client-side bundle
    if (!isServer) {
      config.resolve.fallback = {
        ...config.resolve.fallback,
        fs: false,
        net: false,
        tls: false,
      };
    }
    return config;
  },

  async redirects() {
    return [
      {
        source: '/dashboard/products',
        destination: '/products',
        permanent: true,
      },
      {
        source: '/dashboard/tickets',
        destination: '/tickets',
        permanent: true,
      },
      {
        source: '/customerportal/tickets',
        destination: '/tickets',
        permanent: true,
      },
      {
        source: '/customerportal/tickets/:ticketId',
        destination: '/tickets/:ticketId',
        permanent: true,
      },
      {
        source: '/customerportal',
        destination: '/dashboard',
        permanent: true,
      },
    ];
  },

  // Optional: Add security headers (recommended for production)
  async headers() {
    const embedFrameAncestors =
      process.env.NODE_ENV === 'production'
        ? "'self' vscode-webview: vscode-file:"
        : "'self' http://localhost:3000 http://127.0.0.1:3000 vscode-webview: vscode-file:";
    return [
      {
        // Attachment proxy routes: do NOT add nosniff so browsers don't
        // block binary downloads whose MIME type might differ from the extension.
        source: '/api/jira/attachments/:path*',
        headers: [
          {
            key: 'X-Frame-Options',
            value: 'DENY',
          },
          {
            key: 'Referrer-Policy',
            value: 'strict-origin-when-cross-origin',
          },
        ],
      },
      {
        source: '/embed/:path*',
        headers: [
          {
            key: 'Content-Security-Policy',
            value: `frame-ancestors ${embedFrameAncestors}`,
          },
          {
            key: 'X-Content-Type-Options',
            value: 'nosniff',
          },
          {
            key: 'Referrer-Policy',
            value: 'strict-origin-when-cross-origin',
          },
        ],
      },
      {
        source: '/',
        headers: [
          {
            key: 'X-Frame-Options',
            value: 'DENY',
          },
          {
            key: 'X-Content-Type-Options',
            value: 'nosniff',
          },
          {
            key: 'Referrer-Policy',
            value: 'strict-origin-when-cross-origin',
          },
        ],
      },
      {
        // Exclude /embed/* so X-Frame-Options: DENY does not block the embed iframe.
        source: '/((?!embed).*)',
        headers: [
          {
            key: 'X-Frame-Options',
            value: 'DENY',
          },
          {
            key: 'X-Content-Type-Options',
            value: 'nosniff',
          },
          {
            key: 'Referrer-Policy',
            value: 'strict-origin-when-cross-origin',
          },
        ],
      },
    ];
  },


  // Proxy API requests to Python backend to avoid CORS cookie issues
  // Uses environment variable in production, localhost for development
  async rewrites() {
    const backendUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8080';
    console.log('[Next.js] Rewriting /api/* to:', backendUrl);

    // `fallback` runs only when no local Next.js API route matches, so local
    // /api/datadog/* (etc.) are served by Next while other /api/* calls go
    // to the Python backend.
    return {
      fallback: [
        {
          source: '/api/:path*',
          destination: `${backendUrl}/api/:path*`,
        },
      ],
    };
  },
}

export default nextConfig
