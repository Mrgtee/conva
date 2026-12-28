import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Keep a local demo run from rewriting project instructions or initiating an
  // interactive dependency upgrade. Updates are reviewed and tested separately.
  agentRules: false,
  experimental: { agentUpgrade: false },
};
export default nextConfig;
