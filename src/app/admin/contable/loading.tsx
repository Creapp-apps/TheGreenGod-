import { PageSkeleton } from "@/components/admin/ui/skeleton";

export default function Loading() {
  return <PageSkeleton title="Resumen contable" cards={4} rows={8} />;
}
