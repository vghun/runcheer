import { Anton, Archivo } from 'next/font/google';
import type { ReactNode } from 'react';
import './globals.css';

export const metadata = { title: 'RunCheer' };

// Phones: the page is laid out for the device width and never zoomed by the browser on its own.
export const viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover', themeColor: '#F4F4F2' };

// Free Google fonts, self-hosted by Next at build time, both with Vietnamese glyphs.
// Anton: ultra-condensed headlines and big numbers. Archivo: text, labels and small caps.
const display = Anton({ subsets: ['latin', 'vietnamese'], weight: '400', variable: '--font-display', display: 'swap' });
const body = Archivo({ subsets: ['latin', 'vietnamese'], weight: ['400', '500', '600', '700'], variable: '--font-body', display: 'swap' });

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="vi" className={`${display.variable} ${body.variable}`} suppressHydrationWarning>
      <body suppressHydrationWarning>{children}</body>
    </html>
  );
}
