import ClientProfile from "@/components/v2/owner/ClientProfile";
import { clients } from "@/lib/v2/demo";

export const dynamicParams = false;
export function generateStaticParams() { return clients.map(c => ({ id: c.id })); }
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ClientProfile id={id} />;
}
