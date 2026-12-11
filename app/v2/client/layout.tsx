import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import ClientShell from "@/components/v2/client/ClientShell";
import { DEMO_CLIENT_CTX, getClientPortalData } from "@/lib/v2/portalData";

// Server Component: the access check and the DTO mapping happen here, before anything is sent to the browser.
export default function ClientLayout({ children }: { children: ReactNode }) {
  const data = getClientPortalData(DEMO_CLIENT_CTX);
  if (!data) notFound();
  return <ClientShell data={data}>{children}</ClientShell>;
}
