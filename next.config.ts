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
  // Bank statement PDFs run past the 1 MB default; Vercel itself stops at 4.5 MB.
  experimental: { serverActions: { bodySizeLimit: "4.4mb" } },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
