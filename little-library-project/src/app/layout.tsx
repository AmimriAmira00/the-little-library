import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import '@frontend/styles/fonts';
import '@frontend/styles/index.css';

export const metadata: Metadata = {
  title: 'The Little Library',
  description: 'A personal library: your books on dark walnut shelves, sorted by what you have read.',
  icons: { icon: '/favicon.svg' },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#150d07',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" data-scroll-behavior="smooth">
      <body>{children}</body>
    </html>
  );
}
