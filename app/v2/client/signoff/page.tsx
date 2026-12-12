import { notFound } from "next/navigation";
import SignoffClient from "@/components/v2/client/SignoffClient";
import { clientPortalSignoff } from "@/lib/v2/signoffDemo";

// Server Component: the access check happens on the server; the browser receives only this client's own sign-off.
export default function SignoffPage() {
  const v = clientPortalSignoff();
  if (!v) notFound();
  return <SignoffClient view={v} />;
}
