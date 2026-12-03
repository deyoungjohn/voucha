/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  transpilePackages: ["@voucha/core", "@voucha/mcp", "@voucha/solana"],
};

export default nextConfig;
