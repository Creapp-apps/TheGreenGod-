import { Bar } from "@/components/admin/ui/skeleton";

export default function Loading() {
  return (
    <div className="max-w-3xl space-y-4" aria-busy="true" aria-live="polite">
      <Bar className="h-6 w-40" />
      <Bar className="h-4 w-72" />
      <Bar className="h-24 w-full" />
      {Array.from({ length: 5 }).map((_, i) => (
        <Bar key={i} className="h-20 w-full" />
      ))}
    </div>
  );
}
