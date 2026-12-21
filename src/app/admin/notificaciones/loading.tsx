import { PageSkeleton } from "@/components/admin/ui/skeleton";

export default function Loading() {
  return <PageSkeleton title="Notificaciones" rows={5} toolbar={false} />;
}
