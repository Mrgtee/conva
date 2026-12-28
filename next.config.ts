import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Keep builds reproducible by disabling automatic source and dependency changes.
  agentRules: false,
  experimental: { agentUpgrade: false },
};
export default nextConfig;
