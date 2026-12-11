import path from "node:path";
import type { NextConfig } from "next";
// Static HTML export of the preview only. Dependencies are resolved from the repository root (../node_modules).
const nextConfig: NextConfig = {
  output: "export",
  trailingSlash: true,
  images: { unoptimized: true },
  turbopack: { root: path.resolve(__dirname, "..") },
  outputFileTracingRoot: path.resolve(__dirname, ".."),
};
export default nextConfig;
