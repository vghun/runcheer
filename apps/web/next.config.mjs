/** @type {import('next').NextConfig} */
const nextConfig = {
  // geo-core and shared-types ship TypeScript sources (no build step).
  transpilePackages: ['@runcheer/geo-core', '@runcheer/shared-types'],
  // Dev only: hosts (e.g. the Mac's LAN IP) allowed to load /_next/* dev resources. Without this, opening the
  // page by IP blocks the JS and it stays at the server-rendered "loading" state. Comma-separated.
  allowedDevOrigins: (process.env.DEV_ORIGIN_HOSTS ?? '').split(',').map((s) => s.trim()).filter(Boolean),
};
export default nextConfig;
