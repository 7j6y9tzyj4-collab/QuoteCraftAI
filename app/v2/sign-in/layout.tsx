import type { ReactNode } from "react";
import Shell from "@/components/v2/Shell";

// Sign-in (S01): owner portal language and appearance, full screen — no tab bar before signing in.
export default function SignInLayout({ children }: { children: ReactNode }) {
  return <Shell scope="owner" tabs={[]} brand="QuoteMaister" bare>{children}</Shell>;
}
