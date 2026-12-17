import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  allowedDevOrigins: [
    "**.run.app",
    "**.aistudio.google.com",
    "aistudio.google.com",
    "**.corp.google.com",
    "**.googleusercontent.com",
    "**.localhost",
    "localhost",
    "127.0.0.1",
  ],
  images: {
    unoptimized: true,
  },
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
