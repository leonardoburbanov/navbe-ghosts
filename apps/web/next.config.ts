import type { NextConfig } from "next";


const config: NextConfig = {
  // On Vercel these paths are routed by vercel.json. Locally Next proxies them.
  async rewrites() {
    if (process.env.VERCEL) return [];
    return [
      { source: "/api/:path*", destination: "http://localhost:3001/api/:path*" },
      { source: "/.well-known/:path*", destination: "http://localhost:3001/.well-known/:path*" },
      { source: "/mcp", destination: "http://localhost:3002/mcp" },
    ];
  },
};

export default config;
