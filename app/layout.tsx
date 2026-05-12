import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: '16kHz Recorder',
  description: 'Record voice audio at 16kHz and save as WAV',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
