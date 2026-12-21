import { PageSkeleton } from "@/components/admin/ui/skeleton";

export default function Loading() {
  return <PageSkeleton title="Plantillas" rows={5} toolbar={false} />;
}
