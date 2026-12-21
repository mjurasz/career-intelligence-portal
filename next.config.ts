import type { NextConfig } from "next";

const securityHeaders = [
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
];

const nextConfig: NextConfig = {
  output: "standalone",
  // Server-only packages that must not be bundled by Next.js.
  serverExternalPackages: ["pg", "pg-boss", "pdfkit", "imapflow", "mailparser", "unpdf", "mammoth", "dejavu-fonts-ttf", "pino"],
  // Fonts used by the PDF exporter are read from disk at runtime.
  outputFileTracingIncludes: { "/api/v1/cv/**": ["./node_modules/dejavu-fonts-ttf/ttf/DejaVuSans*.ttf"] },
  agentRules: false,
  experimental: { serverActions: { bodySizeLimit: "10mb" }, agentUpgrade: false },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
