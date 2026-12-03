import type { Metadata, Viewport } from 'next';
import './styles.css';
export const metadata: Metadata = {
  title: '히든라운지 (Breakdoze) — 잠깐 쉬어가는 곳',
  description: '히든라운지에서 잠깐 쉬면서 나누는 익명 대화.',
  metadataBase: new URL('https://breakdoze.com'),
  openGraph: {
    siteName: '히든라운지 (Breakdoze)',
    title: '히든라운지 (Breakdoze) — 잠깐 쉬어가는 곳',
    description: '히든라운지에서 잠깐 쉬면서 나누는 익명 대화.',
  },
};
export const viewport: Viewport = {width: 'device-width', initialScale: 1, viewportFit: 'cover'};
export default function RootLayout({ children }: Readonly<{children: React.ReactNode}>) {
  return <html lang="ko"><body>{children}</body></html>;
}
