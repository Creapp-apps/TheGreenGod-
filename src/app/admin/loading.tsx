// Feedback inmediato al navegar entre secciones: se muestra mientras el servidor
// resuelve la página, en vez de dejar la pantalla anterior congelada.
export default function Loading() {
  return (
    <div className="animate-pulse space-y-4" aria-busy="true" aria-live="polite">
      <div className="h-8 w-48 rounded-md bg-neutral-200" />
      <div className="h-4 w-72 rounded-md bg-neutral-200/70" />
      <div className="mt-6 space-y-2">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="h-14 rounded-lg bg-neutral-100" />
        ))}
      </div>
    </div>
  );
}
