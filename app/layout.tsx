import type { Metadata } from "next";
import localFont from "next/font/local";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ViewportScaler } from "@/components/layout/viewport-scaler";
import { PreferenceEffects } from "@/components/settings/preference-effects";
import "./globals.css";

const geistSans = localFont({
  src: "./fonts/geist-latin.woff2",
  variable: "--font-geist-sans",
  weight: "100 900",
});

const geistMono = localFont({
  src: "./fonts/geist-mono-latin.woff2",
  variable: "--font-geist-mono",
  weight: "100 900",
});

const luckiestGuy = localFont({
  src: "./fonts/luckiest-guy-latin.woff2",
  variable: "--font-luckiest-guy",
  weight: "400",
});

// Per-code-block font choices (see lib/presets.ts FONT_OPTIONS) -- loaded
// once here so every block can reference them via CSS variable, no matter
// which one is actually picked.
const jetbrainsMono = localFont({
  src: "./fonts/jetbrains-mono-latin.woff2",
  variable: "--font-jetbrains-mono",
  weight: "100 800",
});

const firaCode = localFont({
  src: "./fonts/fira-code-latin.woff2",
  variable: "--font-fira-code",
  weight: "300 700",
});

const ibmPlexMono = localFont({
  src: [
    {
      path: "./fonts/ibm-plex-mono-400-latin.woff2",
      weight: "400",
      style: "normal",
    },
    {
      path: "./fonts/ibm-plex-mono-500-latin.woff2",
      weight: "500",
      style: "normal",
    },
  ],
  variable: "--font-ibm-plex-mono",
});

const siteTitle = "Pretty — Make your ideas visible.";
const siteDescription = "A flexible canvas for design boards, presentations, and visual guides. Arrange text, images, and code, then share your work as PNG or PDF.";

export const metadata: Metadata = {
  metadataBase: new URL("https://trypretty.dev"),
  title: {
    default: siteTitle,
    template: "%s · Pretty",
  },
  description: siteDescription,
  openGraph: {
    title: siteTitle,
    description: siteDescription,
    url: "/",
    siteName: "Pretty",
    type: "website",
    images: [
      {
        url: "/showcase/rindwave-bite-back-v6.png",
        width: 1920,
        height: 1080,
        alt: "The pink Rindwave grapefruit soda launch ad, made in Pretty",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: siteTitle,
    description: siteDescription,
    images: ["/showcase/rindwave-bite-back-v6.png"],
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`dark ${geistSans.variable} ${geistMono.variable} ${luckiestGuy.variable} ${jetbrainsMono.variable} ${firaCode.variable} ${ibmPlexMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        <ViewportScaler />
        <PreferenceEffects />
        <TooltipProvider>{children}</TooltipProvider>
      </body>
    </html>
  );
}
