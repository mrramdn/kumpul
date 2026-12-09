import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Menghasilkan .next/standalone: server.js dan hanya paket yang dipakai, supaya image Docker kecil.
  output: "standalone",
  poweredByHeader: false,
  // Dimuat dengan require biasa (tidak dibundel), supaya registry metrik hanya ada satu.
  serverExternalPackages: ["@prometheus-io/client"],
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
