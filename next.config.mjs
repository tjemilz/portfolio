/** @type {import('next').NextConfig} */
const nextConfig = {
  // Self-contained server bundle: smaller image, lower memory footprint
  output: 'standalone',
  poweredByHeader: false,
  images: {
    unoptimized: true,
  },
  async redirects() {
    return [
      { source: '/bw', destination: '/gallery/bw', permanent: true },
      { source: '/streets', destination: '/gallery/streets', permanent: true },
      { source: '/explore', destination: '/gallery/explore', permanent: true },
      { source: '/private-galleries', destination: '/galleries', permanent: false },
    ];
  },
  // Local development only: in production Nginx routes /api to Django
  async rewrites() {
    return [
      {
        source: '/api/:path*',
        destination: `${process.env.INTERNAL_API_URL || 'http://127.0.0.1:8000'}/api/:path*`,
      },
    ];
  },
};

export default nextConfig;
