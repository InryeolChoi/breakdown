import type { Metadata, Viewport } from 'next';
import './styles.css';
import {loungeImage, shareMetadata} from '../lib/seo';
// Default for the V1 lounge pages; the airport and the legal pages set their own.
export const metadata: Metadata = {
  metadataBase: new URL('https://breakdoze.com'),
  ...shareMetadata({
    title: '히든라운지 (Breakdoze) — 잠깐 쉬어가는 곳',
    description: '히든라운지에서 잠깐 쉬면서 나누는 익명 대화.',
    image: loungeImage,
  }),
};
export const viewport: Viewport = {width: 'device-width', initialScale: 1, viewportFit: 'cover'};
export default function RootLayout({ children }: Readonly<{children: React.ReactNode}>) {
  return <html lang="ko"><body>{children}</body></html>;
}
