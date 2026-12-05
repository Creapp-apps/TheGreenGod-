import { Bar } from "@/components/admin/ui/skeleton";

// Aparece al instante al abrir una ficha, mientras el servidor resuelve los datos.
export default function Loading() {
  return (
    <div className="space-y-6" aria-busy="true" aria-live="polite">
      <div className="flex items-center gap-3">
        <Bar className="size-10 rounded-xl" />
        <Bar className="h-7 w-48" />
      </div>
      <div className="grid gap-6 lg:grid-cols-[22rem_minmax(0,1fr)] lg:items-start">
        <div className="space-y-4 rounded-3xl border border-neutral-200/70 bg-white p-6 shadow-sm">
          <div className="flex flex-col items-center gap-3">
            <Bar className="size-24 rounded-full" />
            <Bar className="h-5 w-40" />
            <Bar className="h-4 w-20" />
          </div>
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="flex justify-between gap-4">
              <Bar className="h-4 w-20" />
              <Bar className="h-4 w-28" />
            </div>
          ))}
        </div>
        <div className="space-y-4">
          <Bar className="h-12 w-96 max-w-full rounded-2xl" />
          <div className="space-y-3 rounded-2xl border border-neutral-200/70 bg-white p-6 shadow-sm">
            <Bar className="h-5 w-44" />
            <Bar className="h-4 w-full" />
            <Bar className="h-4 w-4/5" />
            <Bar className="h-24 w-full" />
          </div>
        </div>
      </div>
    </div>
  );
}
