import type { Metadata, Viewport } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: '위키독스 → PDF',
  description: '위키독스 책 주소를 넣으면 서버가 모든 페이지를 모아 PDF 한 권으로 만들어 줍니다.',
};
export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#f4f7fb' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ko">
      <body>{children}</body>
    </html>
  );
}
