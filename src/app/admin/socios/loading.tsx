import { Bar } from "@/components/admin/ui/skeleton";

export default function Loading() {
  return (
    <div className="space-y-4" aria-busy="true" aria-live="polite">
      <Bar className="h-8 w-40" />
      <Bar className="h-4 w-56" />
      <Bar className="h-12 w-full rounded-2xl" />
      <div className="space-y-3 pt-2">
        {Array.from({ length: 5 }).map((_, i) => (
          <Bar key={i} className="h-[4.5rem] w-full rounded-2xl" />
        ))}
      </div>
    </div>
  );
}
