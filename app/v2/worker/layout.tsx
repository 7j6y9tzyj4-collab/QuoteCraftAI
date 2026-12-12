import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import WorkerShell from "@/components/v2/worker/WorkerShell";
import { DEMO_WORKER_CTX, getWorkerPortalData } from "@/lib/v2/portalData";

// Server Component: the access check and the DTO mapping happen here, before anything is sent to the browser.
export default function WorkerLayout({ children }: { children: ReactNode }) {
  const data = getWorkerPortalData(DEMO_WORKER_CTX);
  if (!data) notFound();
  return <WorkerShell data={data}>{children}</WorkerShell>;
}
