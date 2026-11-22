import { ClerkProvider } from "@clerk/nextjs";
import type { Metadata, Viewport } from "next";
import { Big_Shoulders, Libre_Franklin } from "next/font/google";
import type { ReactNode } from "react";
import { clerkAppearance, clerkLocalization } from "@/lib/clerk-appearance";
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
      {/* The first stop for a keyboard: jump past the header to the page. */}
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-[3px] focus:bg-signal focus:px-4 focus:py-2 focus:font-semibold focus:text-ink"
      >
        Skip to the content
      </a>
      <ClerkProvider appearance={clerkAppearance} localization={clerkLocalization}>
        <Providers>{children}</Providers>
      </ClerkProvider>
    </body>
  </html>
);

export default RootLayout;
