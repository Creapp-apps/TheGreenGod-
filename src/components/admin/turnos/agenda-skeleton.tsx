import type { View } from "./calendar-math";

const bar = "animate-pulse rounded bg-neutral-200/70";

/** Esqueleto de la agenda mientras llegan los datos del período elegido. */
export function AgendaSkeleton({ view }: { view: View }) {
  if (view === "mes") {
    return (
      <div className="space-y-3" aria-busy="true" aria-label="Cargando agenda">
        <div className={`${bar} h-4 w-64`} />
        <div className="overflow-hidden rounded-lg border border-neutral-200">
          <div className="grid grid-cols-7 border-b border-neutral-200 bg-neutral-50">
            {Array.from({ length: 7 }).map((_, i) => (
              <div key={i} className="p-2">
                <div className={`${bar} mx-auto h-3 w-8`} />
              </div>
            ))}
          </div>
          <div className="grid grid-cols-7">
            {Array.from({ length: 35 }).map((_, i) => (
              <div key={i} className="min-h-24 space-y-2 border-b border-l border-neutral-200 p-2">
                <div className={`${bar} h-3 w-5`} />
                {i % 4 === 0 && <div className={`${bar} h-4 w-full`} />}
                {i % 6 === 0 && <div className={`${bar} h-4 w-4/5`} />}
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }
  const cols = view === "dia" ? 1 : view === "3dias" ? 3 : 7;
  return (
    <div className="space-y-3" aria-busy="true" aria-label="Cargando agenda">
      <div className={`${bar} h-4 w-64`} />
      <div className="overflow-hidden rounded-lg border border-neutral-200">
        <div className="flex border-b border-neutral-200 bg-neutral-50">
          <div className="w-12 shrink-0" />
          {Array.from({ length: cols }).map((_, i) => (
            <div key={i} className="flex-1 border-l border-neutral-200 p-2">
              <div className={`${bar} mx-auto h-4 w-16`} />
            </div>
          ))}
        </div>
        <div className="flex" style={{ height: 8 * 64 }}>
          <div className="w-12 shrink-0 space-y-[50px] pt-4">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className={`${bar} ml-auto mr-1 h-2.5 w-7`} />
            ))}
          </div>
          {Array.from({ length: cols }).map((_, c) => (
            <div key={c} className="relative flex-1 border-l border-neutral-200">
              {[0, 1, 2].map((k) => (
                <div
                  key={k}
                  className={`${bar} absolute inset-x-1.5`}
                  style={{ top: 40 + ((c * 70 + k * 150) % 330), height: 46 + ((c + k) % 3) * 22 }}
                />
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
