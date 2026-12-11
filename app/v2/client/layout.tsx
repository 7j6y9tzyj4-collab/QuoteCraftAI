"use client";
import type { ReactNode } from "react";
import { LayoutDashboard, FileText, CreditCard, Images } from "lucide-react";
import Shell, { type TabDef } from "@/components/v2/Shell";
import { portal } from "@/lib/v2/demo2";

// Client Portal preview. The contractor's brand comes first; the client sees only their own project:
// contract, payments, shared documents and photos — never costs, profit or wages.
const TABS: TabDef[] = [
  { href: "/v2/client", label: "Overview", Icon: LayoutDashboard },
  { href: "/v2/client/documents", label: "Documents", Icon: FileText, also: ["/v2/client/doc"] },
  { href: "/v2/client/payments", label: "Payments", Icon: CreditCard },
  { href: "/v2/client/photos", label: "Photos", Icon: Images },
];
export default function ClientLayout({ children }: { children: ReactNode }) {
  return <Shell scope="client" tabs={TABS} brand={portal.company.name} footer={<span>Powered by QuoteMaister</span>}>{children}</Shell>;
}
