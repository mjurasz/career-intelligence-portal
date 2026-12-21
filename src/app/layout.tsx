import type { Metadata } from "next";
import { ThemeProvider } from "next-themes";
import { getLocale } from "@/lib/i18n-server";
import "./globals.css";

export const metadata: Metadata = { title: "Career Intelligence Portal", description: "Personal career intelligence assistant" };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const locale = await getLocale();
  return (
    <html lang={locale} suppressHydrationWarning>
      <body className="min-h-screen font-sans antialiased">
        <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
          {children}
        </ThemeProvider>
      </body>
    </html>
  );
}
