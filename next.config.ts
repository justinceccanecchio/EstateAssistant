import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Pages retired in this release point somewhere useful instead of 404ing.
  async redirects() {
    return [
      { source: "/demo", destination: "/how-it-works", permanent: false },
      { source: "/pricing", destination: "/how-it-works", permanent: false },
      { source: "/demo-company", destination: "/", permanent: false },
      { source: "/projects", destination: "/dashboard", permanent: false },
      { source: "/sales/new", destination: "/projects/new", permanent: false },
    ];
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=()" },
        ],
      },
    ];
  },
};

export default nextConfig;
