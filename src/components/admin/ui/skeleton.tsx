// Esqueletos de carga con el brillo del panel (.tgg-shimmer). Se muestran al instante al
// cambiar de sección, mientras el servidor resuelve la página.
const block = "tgg-shimmer rounded-md bg-neutral-200/80";

export function Bar({ className = "" }: { className?: string }) {
  return <div className={`${block} ${className}`} />;
}

export function PageSkeleton({ title, cards = 0, rows = 6, toolbar = true }: { title: string; cards?: number; rows?: number; toolbar?: boolean }) {
  return (
    <div className="space-y-4" aria-busy="true" aria-live="polite">
      <h1 className="text-lg font-semibold">{title}</h1>
      {cards > 0 ? (
        <div className={`grid gap-3 ${cards === 3 ? "sm:grid-cols-3" : "sm:grid-cols-2 lg:grid-cols-4"}`}>
          {Array.from({ length: cards }).map((_, i) => (
            <div key={i} className="space-y-2 rounded-lg border border-neutral-200 bg-white p-4">
              <Bar className="h-3 w-20" />
              <Bar className="h-7 w-32" />
            </div>
          ))}
        </div>
      ) : null}
      {toolbar ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Bar className="h-9 w-56" />
          <Bar className="h-9 w-40" />
        </div>
      ) : null}
      <div className="overflow-hidden rounded-lg border border-neutral-200 bg-white">
        {Array.from({ length: rows }).map((_, i) => (
          <div key={i} className="flex items-center gap-4 border-t border-neutral-100 px-4 py-3 first:border-t-0">
            <Bar className="h-4 w-20" />
            <Bar className="h-4 flex-1" />
            <Bar className="h-4 w-24" />
          </div>
        ))}
      </div>
    </div>
  );
}
