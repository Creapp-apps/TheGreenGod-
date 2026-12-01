import { cn } from "@/lib/utils";

// Burbujas de mentira mientras carga un chat: alternan entrante/saliente con la misma forma
// que las reales (rounded-2xl, máx. 75%). Brillo con transform (::after) y sin animación
// si el sistema pide movimiento reducido (ver .tgg-shimmer en globals.css).
const BUBBLES: { out: boolean; w: string; lines: number }[] = [
  { out: false, w: "w-[58%]", lines: 2 },
  { out: true, w: "w-[42%]", lines: 1 },
  { out: false, w: "w-[34%]", lines: 1 },
  { out: true, w: "w-[64%]", lines: 2 },
  { out: false, w: "w-[48%]", lines: 1 },
  { out: true, w: "w-[30%]", lines: 1 },
];

export function ChatSkeleton({ className }: { className?: string }) {
  return (
    <div role="status" aria-busy="true" className={cn("space-y-2", className)}>
      <span className="sr-only">Cargando mensajes…</span>
      {BUBBLES.map((b, i) => (
        <div key={i} aria-hidden="true" className={cn("flex", b.out ? "justify-end" : "justify-start")}>
          <div
            className={cn(
              "tgg-shimmer max-w-[75%] space-y-1.5 rounded-2xl px-3 py-2.5",
              b.w,
              b.out ? "bg-emerald-900/10" : "bg-neutral-100",
            )}
          >
            {Array.from({ length: b.lines }).map((_, j) => (
              <div
                key={j}
                className={cn(
                  "h-2.5 rounded-full",
                  b.out ? "bg-emerald-900/15" : "bg-neutral-200",
                  j === b.lines - 1 && b.lines > 1 ? "w-2/3" : "w-full",
                )}
              />
            ))}
            <div className={cn("ml-auto h-2 w-8 rounded-full", b.out ? "bg-emerald-900/10" : "bg-neutral-200/80")} />
          </div>
        </div>
      ))}
    </div>
  );
}
