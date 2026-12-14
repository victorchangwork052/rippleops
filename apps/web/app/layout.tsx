import type { Metadata } from "next";
import { Inter } from "next/font/google";

import { AppShell } from "@/components/app-shell";
import { CurrentEventProvider } from "@/lib/current-event";
import { LangProvider } from "@/lib/i18n";
import { getLang } from "@/lib/i18n/server";

import "./globals.css";

const inter = Inter({ variable: "--font-inter", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "RippleOps — Change Impact Intelligence",
  description: "Trace product dependencies, quantify financial impact, simulate scenarios, and coordinate the next action.",
};

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const lang = await getLang();
  return (
    <html lang={lang === "zh" ? "zh-Hant" : "en"} className={inter.variable}>
      <body>
        <LangProvider lang={lang}>
          <CurrentEventProvider>
            <AppShell>{children}</AppShell>
          </CurrentEventProvider>
        </LangProvider>
      </body>
    </html>
  );
}
