"use client";
import type { ReactNode } from "react";
import { House, FolderKanban, FileText, Users, Ellipsis } from "lucide-react";
import Shell, { type TabDef } from "@/components/v2/Shell";
import SetupGuard from "@/components/v2/owner/SetupGuard";

const TABS: TabDef[] = [
  { href: "/v2", label: "Home", Icon: House },
  { href: "/v2/projects", label: "Projects", Icon: FolderKanban },
  { href: "/v2/estimates", label: "Estimates", Icon: FileText },
  { href: "/v2/clients", label: "Clients", Icon: Users },
  { href: "/v2/more", label: "More", Icon: Ellipsis, also: ["/v2/finances", "/v2/tools"] },
];
export default function OwnerLayout({ children }: { children: ReactNode }) {
  return <Shell scope="owner" tabs={TABS} brand="QuoteMaister"><SetupGuard />{children}</Shell>;
}
