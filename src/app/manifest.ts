import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/',
    name: 'Success Sarthi School ERP',
    short_name: 'Sarthi',
    description:
      'School website, parent/student/teacher portal, NFC attendance scanner, billing counter, and admin ERP for Success Sarthi.',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    background_color: '#F8F9FA',
    theme_color: '#0F2942',
    icons: [
      {
        src: '/pwa-192x192.png',
        sizes: '192x192',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/pwa-512x512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/pwa-maskable-512x512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
    ],
  };
}
