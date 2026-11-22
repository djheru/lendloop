import { ClerkProvider } from "@clerk/nextjs";
import type { Metadata, Viewport } from "next";
import { Big_Shoulders, Libre_Franklin } from "next/font/google";
import type { ReactNode } from "react";
import { clerkAppearance } from "@/lib/clerk-appearance";
import { Providers } from "./providers";
import "./globals.css";

const display = Big_Shoulders({
  subsets: ["latin"],
  weight: ["700", "800", "900"],
  variable: "--font-big-shoulders",
  display: "swap",
  // Next.js has no fallback metrics for this family.
  adjustFontFallback: false,
});

const sans = Libre_Franklin({
  subsets: ["latin"],
  variable: "--font-libre-franklin",
  display: "swap",
});

export const metadata: Metadata = {
  title: { default: "LendLoop", template: "%s | LendLoop" },
  description: "Borrow what you need. Lend what you don't. A tool-lending board for your neighborhood.",
};

export const viewport: Viewport = {
  themeColor: "#1c4a40",
};

interface RootLayoutProps {
  children: ReactNode;
}

const RootLayout = ({ children }: RootLayoutProps) => (
  <html lang="en" className={`${display.variable} ${sans.variable}`}>
    <body>
      <ClerkProvider appearance={clerkAppearance}>
        <Providers>{children}</Providers>
      </ClerkProvider>
    </body>
  </html>
);

export default RootLayout;
