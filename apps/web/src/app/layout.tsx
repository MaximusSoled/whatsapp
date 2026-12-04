import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'ZapLaunch — Automação WhatsApp & Lançamentos',
  description: 'Central de grupos, lançamentos meteóricos, funis e disparos 1x1.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="pt-BR" className="dark">
      <body className="bg-[#09090b] text-zinc-100 antialiased selection:bg-emerald-500/30">
        {children}
      </body>
    </html>
  );
}
