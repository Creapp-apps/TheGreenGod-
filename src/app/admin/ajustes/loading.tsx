import { Bar } from "@/components/admin/ui/skeleton";

// Dentro del layout de Ajustes (el menú lateral queda fijo; solo carga el contenido).
export default function Loading() {
  return (
    <div className="max-w-2xl space-y-4" aria-busy="true" aria-live="polite">
      <Bar className="h-6 w-48" />
      <Bar className="h-4 w-80" />
      <div className="grid gap-4 pt-2 sm:grid-cols-2">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="space-y-2">
            <Bar className="h-3 w-24" />
            <Bar className="h-10 w-full" />
          </div>
        ))}
      </div>
    </div>
  );
}
