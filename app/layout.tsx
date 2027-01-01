import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import "./globals.css";

/** The link preview (WhatsApp etc.): picture and name only. The address is read from the request, so it works on any domain. */
export async function generateMetadata(): Promise<Metadata> {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  const image = { url: "/og.jpg", width: 1080, height: 1350, alt: "SAMZ AI" };
  return {
    metadataBase: new URL(`${proto.split(",")[0]}://${host.split(",")[0]}`),
    title: "SAMZ AI",
    openGraph: { title: "SAMZ AI", siteName: "SAMZ AI", type: "website", url: "/", images: [image] },
    twitter: { card: "summary_large_image", title: "SAMZ AI", images: [image.url] },
  };
}

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  // the keyboard shrinks the page (so the message box sits on top of it) instead of sliding the whole screen up
  interactiveWidget: "resizes-content",
  themeColor: "#070b1a",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-theme="dark" suppressHydrationWarning>
      <body>{children}</body>
    </html>
  );
}
