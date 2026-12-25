import type { Metadata, Viewport } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Success Sarthi — School Website, PWA Portal & ERP',
  description:
    'School website, mobile-first PWA portal, and ERP for Success Sarthi. Dual-environment Next.js architecture: Vercel + Supabase (UAT) and AWS Amplify + AWS Backend (Production).',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'default',
    title: 'Sarthi',
  },
  icons: {
    icon: '/icon.svg',
    apple: '/apple-touch-icon.png',
  },
};

export const viewport: Viewport = {
  themeColor: '#0F2942',
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,500;9..144,600;9..144,700&family=JetBrains+Mono:wght@400;500;600&family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap"
          rel="stylesheet"
        />
      </head>
      <body className="bg-[#F8F9FA] text-[#0F172A] antialiased selection:bg-[#0F2942] selection:text-white">
        {children}
      </body>
    </html>
  );
}
