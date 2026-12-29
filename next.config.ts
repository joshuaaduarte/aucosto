import type { NextConfig } from "next";

// Baseline security headers for every route. Deliberately not a full script
// CSP (Next's inline bootstrap scripts would need nonces); these cover
// clickjacking, MIME sniffing, and referrer leakage without breaking anything.
const securityHeaders = [
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), payment=()" },
];

const nextConfig: NextConfig = {
  experimental: {
    // Bank statement PDFs run past the 1 MB default; Vercel itself stops at 4.5 MB.
    serverActions: { bodySizeLimit: "4.4mb" },
    // Going back to a page seen in the last 30 seconds shows it at once instead
    // of asking the server again. Server actions that revalidate clear it, and
    // LiveRefresh clears it when something changes elsewhere.
    staleTimes: { dynamic: 30 },
  },
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      // Mini Josh's 3D files carry their version in the address (src/lib/mini-me-art.ts), so a browser can keep them.
      {
        source: "/mini-me/:file(.*\\.glb)",
        has: [{ type: "query", key: "v" }],
        headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }],
      },
    ];
  },
};

export default nextConfig;
