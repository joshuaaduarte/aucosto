import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import Script from "next/script";
import "./globals.css";

// Fonts are self-hosted (latin, variable weight; files from Fontsource, SIL
// OFL). `next/font/google` downloads them at build time, and that download
// failing intermittently broke production and preview builds several times.
const interTight = localFont({
  src: "./fonts/inter-tight-latin-wght-normal.woff2",
  variable: "--font-inter-tight",
  display: "swap",
  weight: "100 900",
});

const jetbrains = localFont({
  src: "./fonts/jetbrains-mono-latin-wght-normal.woff2",
  variable: "--font-jetbrains",
  display: "swap",
  weight: "100 800",
});

export const metadata: Metadata = {
  // Absolute base for the link-preview image (opengraph-image.tsx).
  metadataBase: new URL("https://aucosto.com"),
  title: "Aucosto | Personal workspace",
  description: "A day planner that fills itself in: see where your day actually went, with your plan next to what really happened.",
  applicationName: "Aucosto",
  // Installed-app (Add to Home Screen) behavior on iOS: run standalone
  // without Safari chrome, extend under the status bar (black-translucent -
  // the mobile header pads itself with --safe-area-top to compensate).
  appleWebApp: {
    capable: true,
    title: "Aucosto",
    statusBarStyle: "black-translucent",
  },
};

// viewport-fit=cover lets env(safe-area-inset-*) resolve on notched phones
// (used by the bottom-sheet modals to clear the home indicator).
// themeColor tints the browser/status-bar chrome to match the app surface.
export const viewport: Viewport = {
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#FAFAF8" },
    { media: "(prefers-color-scheme: dark)", color: "#191919" },
  ],
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html data-scroll-behavior="smooth"
      lang="en"
      className={`${interTight.variable} ${jetbrains.variable} h-full antialiased`}
      // The beforeInteractive theme script sets data-theme from localStorage
      // before hydration - an intentional, attribute-level mismatch.
      suppressHydrationWarning
    >
      <head>
        <Script id="aucosto-theme-init" strategy="beforeInteractive">
          {`try{var t=localStorage.getItem("aucosto-theme");if(t)document.documentElement.setAttribute("data-theme",t)}catch(e){}`}
        </Script>
      </head>
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
