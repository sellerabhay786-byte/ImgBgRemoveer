import type { Metadata } from 'next';
import {
  Bricolage_Grotesque,
  JetBrains_Mono,
  Plus_Jakarta_Sans,
} from 'next/font/google';
import './globals.css';

const bricolage = Bricolage_Grotesque({
  subsets: ['latin'],
  weight: ['500', '600', '700'],
  variable: '--font-bricolage',
});

const jakarta = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-jakarta',
});

const jetbrains = JetBrains_Mono({
  subsets: ['latin'],
  weight: ['400', '500'],
  variable: '--font-jetbrains',
});

export const metadata: Metadata = {
  title: 'WhiteStudio — Product Photo Background Removal & REST API',
  description:
    'Remove backgrounds from product photos, place subjects on pure white with a grounded contact shadow, sharpen details, and automate via REST API.',
  openGraph: {
    title: 'WhiteStudio — Product Photo Background Removal & REST API',
    description:
      'Remove backgrounds from product photos, place subjects on pure white with a grounded contact shadow, sharpen details, and automate via REST API.',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'WhiteStudio — Product Photo Background Removal & REST API',
    description:
      'Remove backgrounds from product photos, place subjects on pure white with a grounded contact shadow, sharpen details, and automate via REST API.',
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="en"
      className={`${bricolage.variable} ${jakarta.variable} ${jetbrains.variable}`}
    >
      <body suppressHydrationWarning>{children}</body>
    </html>
  );
}
