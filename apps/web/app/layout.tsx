import { Be_Vietnam_Pro, Bricolage_Grotesque } from 'next/font/google';
import type { ReactNode } from 'react';
import './globals.css';

export const metadata = { title: 'RunCheer' };

// Phones: the page is laid out for the device width and never zoomed by the browser on its own.
export const viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover', themeColor: '#F2F1EC' };

// Free Google fonts, self-hosted by Next at build time, both with Vietnamese glyphs.
// Bricolage Grotesque: headlines and big numbers (variable, optical size follows the font size).
// Be Vietnam Pro: text, labels and buttons.
const display = Bricolage_Grotesque({ subsets: ['latin', 'vietnamese'], axes: ['opsz'], variable: '--font-display', display: 'swap' });
const body = Be_Vietnam_Pro({ subsets: ['latin', 'vietnamese'], weight: ['300', '400', '500', '600', '700'], variable: '--font-body', display: 'swap' });

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="vi" className={`${display.variable} ${body.variable}`} suppressHydrationWarning>
      <body suppressHydrationWarning>{children}</body>
    </html>
  );
}
