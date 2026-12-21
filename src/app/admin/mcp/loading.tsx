import { PageSkeleton } from "@/components/admin/ui/skeleton";

export default function Loading() {
  return <PageSkeleton title="Conexión de asistentes (MCP)" rows={4} toolbar={false} />;
}
