import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The postgres driver is a Node library; keep it out of the bundler.
  serverExternalPackages: ["postgres"],
};

export default nextConfig;
