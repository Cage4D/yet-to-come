import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import './globals.css';

export const metadata: Metadata = {
  title: 'Yet to Come: see what breaks next Christmas',
  description: 'Developers can see what will break in their project next Christmas, so they can fix it today.',
  // The icon and preview picture sit beside this file. Both are photographs of the approved home page.
  metadataBase: new URL(process.env.PUBLIC_URL ?? 'https://ytc-home-caehq.sprites.app'),
  openGraph: { type: 'website', siteName: 'Yet to Come' },
  twitter: { card: 'summary_large_image' },
};
export const viewport: Viewport = { width: 'device-width', initialScale: 1 };

export default function RootLayout({ children }: { children: ReactNode }) {
  return <html lang="en"><body>{children}</body></html>;
}
