import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import Shell from "@/components/v2/Shell";
import "./v2.css";

// QuoteMaister 2.0 — design preview with sample data. Not linked from the app, not indexed, no Supabase access.
export const metadata: Metadata = {
  title: "QuoteMaister 2.0 — preview",
  robots: { index: false, follow: false },
};
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#F5F5F7" },
    { media: "(prefers-color-scheme: dark)", color: "#000000" },
  ],
};

export default function V2Layout({ children }: { children: ReactNode }) {
  return <Shell>{children}</Shell>;
}
