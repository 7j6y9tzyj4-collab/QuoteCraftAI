import "./globals.css";
import "./qm2-app.css";
import "./home-v2.css";
import "./qm2-theme.css";
import "./qm2-dark.css";
import KeyboardGuard from "@/components/KeyboardGuard";
import QmDialogHost from "@/components/qm2/dialog";
import PhotoLightbox from "@/components/PhotoLightbox";
export const metadata = { title: "QuoteMaister", description: "Estimate faster. Win more jobs.", manifest: "/manifest.webmanifest", appleWebApp: { capable: true, title: "QuoteMaister", statusBarStyle: "black" as const }, icons: { icon: "/icon-192.png", apple: "/apple-touch-icon.png" } };
export const viewport = { width: "device-width", initialScale: 1, viewportFit: "cover" as const, interactiveWidget: "resizes-content" as const };
export default function RootLayout({children}:{children:React.ReactNode}) {
  return <html lang="uk"><body><KeyboardGuard/><QmDialogHost/><PhotoLightbox/>{children}</body></html>;
}
