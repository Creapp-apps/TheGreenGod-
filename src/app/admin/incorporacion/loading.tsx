import { Bar } from "@/components/admin/ui/skeleton";

export default function Loading() {
  return (
    <div className="space-y-4" aria-busy="true" aria-live="polite">
      <Bar className="h-8 w-44" />
      <Bar className="h-4 w-72" />
      <div className="grid gap-3 md:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <Bar key={i} className="h-56 w-full rounded-2xl" />
        ))}
      </div>
    </div>
  );
}
