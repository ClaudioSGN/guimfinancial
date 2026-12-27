import type { Metadata, Viewport } from "next";
import { ReactNode } from "react";
import { Inter, Space_Grotesk } from "next/font/google";
import "./globals.css";
import { PwaRegister } from "@/components/PwaRegister";
import { DailyReminderWatcher } from "@/components/DailyReminderWatcher";
import { LanguageProvider } from "@/lib/language";
import { AuthProvider } from "@/lib/auth";
import { CurrencyProvider } from "@/lib/currency";
import { AuthGate } from "@/components/AuthGate";

const interfaceFont = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
});

const displayFont = Space_Grotesk({
  subsets: ["latin"],
  variable: "--font-space-grotesk",
  weight: ["500", "600", "700"],
});

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_APP_URL ?? "https://guimfinancial.vercel.app"),
  title: "GuimFinancial",
  description: "Um painel claro para acompanhar contas, cartões, orçamento e investimentos.",
  openGraph: {
    title: "GuimFinancial",
    description: "Um painel claro para acompanhar contas, cartões, orçamento e investimentos.",
    type: "website",
    siteName: "GuimFinancial",
    images: [{ url: "/opengraph-image", width: 1200, height: 630, alt: "GuimFinancial — painel financeiro pessoal" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "GuimFinancial",
    description: "Um painel claro para acompanhar contas, cartões, orçamento e investimentos.",
    images: ["/opengraph-image"],
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="pt-BR" suppressHydrationWarning>
      <body
        className={`${interfaceFont.variable} ${displayFont.variable} min-h-screen antialiased`}
        suppressHydrationWarning
      >
        <LanguageProvider>
          <CurrencyProvider>
            <AuthProvider>
              <DailyReminderWatcher />
              <PwaRegister />
              <AuthGate>{children}</AuthGate>
            </AuthProvider>
          </CurrencyProvider>
        </LanguageProvider>
      </body>
    </html>
  );
}
