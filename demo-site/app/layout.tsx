import type { ReactNode } from "react";
export const metadata = { title: "QuoteMaister 2.0 — demo", robots: { index: false, follow: false } };
export const viewport = { width: "device-width", initialScale: 1, viewportFit: "cover" as const };
export default function RootLayout({ children }: { children: ReactNode }) {
  return <html lang="en"><body style={{ margin: 0 }}>{children}</body></html>;
}
