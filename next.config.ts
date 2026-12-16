import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  allowedDevOrigins: ['192.168.68.67'],
  // Preserve PostHog API paths with trailing slashes.
  skipTrailingSlashRedirect: true,
  async redirects() {
    return [
      {
        source: "/:path*",
        has: [{ type: "host", value: "1306\\.veedahl\\.com" }],
        destination: "https://pa.team1306.com/:path*",
        permanent: true,
      },
    ];
  },
};

export default nextConfig;
