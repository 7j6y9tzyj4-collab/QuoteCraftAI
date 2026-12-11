import ProjectDetails from "@/components/v2/owner/ProjectDetails";
import { projects } from "@/lib/v2/demo";

export const dynamicParams = false;
export function generateStaticParams() { return projects.map(p => ({ id: p.id })); }
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ProjectDetails id={id} />;
}
