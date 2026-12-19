import type { ProvinceCode, ProvinceCount } from "@/lib/finanzas/jurisdiction";
import { provinceName } from "@/lib/finanzas/jurisdiction";

// Mapa de calor de Argentina como grilla de provincias (cartograma): sin dependencias ni geocodificación,
// y sin puntos individuales. Posición aproximada (columna, fila) de cada provincia.
const POS: Record<ProvinceCode, [number, number]> = {
  SA: [1, 0], JY: [2, 0], FM: [4, 0], MN: [5, 0],
  CT: [1, 1], TM: [2, 1], SE: [3, 1], CC: [4, 1],
  LR: [1, 2], CB: [3, 2], SF: [4, 2], CN: [5, 2],
  SJ: [0, 3], SL: [2, 3], ER: [4, 3],
  MZ: [0, 4], LP: [2, 4], BA: [3, 4], CABA: [4, 4],
  NQ: [1, 5], RN: [2, 5],
  CH: [1, 6], SC: [1, 7], TF: [1, 8],
};

export function HeatMap({ counts }: { counts: ProvinceCount[] }) {
  const by = new Map(counts.map((c) => [c.code, c]));
  const max = Math.max(1, ...counts.filter((c) => c.code !== "sin_dato").map((c) => c.count));
  const sinDato = by.get("sin_dato")?.count ?? 0;
  return (
    <div className="space-y-3">
      <div className="grid w-full max-w-md gap-1.5" style={{ gridTemplateColumns: "repeat(6, minmax(0, 1fr))" }}>
        {(Object.entries(POS) as [ProvinceCode, [number, number]][]).map(([code, [col, row]]) => {
          const c = by.get(code);
          const n = c?.count ?? 0;
          const alpha = n > 0 ? 0.18 + 0.82 * (n / max) : 0;
          return (
            <div
              key={code}
              title={`${provinceName(code)}: ${c?.hidden ? "pocos casos" : n}`}
              className="flex aspect-square flex-col items-center justify-center rounded-md border border-neutral-200 text-[11px] leading-tight"
              style={{ gridColumn: col + 1, gridRow: row + 1, backgroundColor: n > 0 ? `rgba(21, 128, 61, ${alpha})` : c?.hidden ? "rgb(245, 245, 244)" : "white", color: alpha > 0.55 ? "white" : undefined }}
            >
              <span className="font-semibold">{code}</span>
              <span>{c?.hidden ? "<3" : n > 0 ? n : "·"}</span>
            </div>
          );
        })}
      </div>
      <p className="text-xs text-neutral-500">Cada casillero es una provincia; el verde más intenso son más pedidos. Las zonas con menos de 3 casos se agrupan como «&lt;3» para no identificar personas. Sin provincia: {sinDato}.</p>
    </div>
  );
}
