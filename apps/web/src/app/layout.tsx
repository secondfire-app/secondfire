import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { GeistSans } from 'geist/font/sans';
import './globals.css';
export const metadata: Metadata = { title: 'Koala Manager', description: 'Persone, reparti e aziende.' };
export default function RootLayout({ children }: { children: ReactNode }) { return <html lang="it"><body className={GeistSans.variable}>{children}</body></html>; }
