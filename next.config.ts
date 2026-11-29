import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async redirects() {
    return [
      // El wizard /tramitar-reprocann fue reemplazado por el funnel /asociarme.
      { source: "/tramitar-reprocann", destination: "/asociarme", permanent: true },
    ];
  },
};

export default nextConfig;
