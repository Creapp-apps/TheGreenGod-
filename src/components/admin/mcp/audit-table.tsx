import { Select } from "@/components/admin/ui/select";
import { RESULT_LABEL, fmt, type AuditView } from "./labels";

export function AuditTable({ rows, people, showPerson, filters }: { rows: AuditView[]; people: { id: string; name: string }[]; showPerson: boolean; filters: { persona?: string; herramienta?: string; resultado?: string } }) {
  return (
    <div className="space-y-3">
      <form method="get" className="flex flex-wrap items-end gap-2 text-sm">
        {showPerson ? (
          <div className="grid gap-1">
            <span className="text-xs text-neutral-500">Persona</span>
            <Select name="persona" defaultValue={filters.persona ?? ""} aria-label="Persona" className="min-w-44" options={[{ value: "", label: "Todas" }, ...people.map((p) => ({ value: p.id, label: p.name }))]} />
          </div>
        ) : null}
        <label className="grid gap-1">
          <span className="text-xs text-neutral-500">Herramienta</span>
          <input name="herramienta" defaultValue={filters.herramienta ?? ""} placeholder="turnos_listar" className="h-9 rounded-md border border-neutral-300 px-2 text-sm outline-none transition-[border-color,box-shadow] hover:border-neutral-400 focus:border-neutral-900 focus:ring-3 focus:ring-neutral-900/10" />
        </label>
        <div className="grid gap-1">
          <span className="text-xs text-neutral-500">Resultado</span>
          <Select name="resultado" defaultValue={filters.resultado ?? ""} aria-label="Resultado" className="min-w-36" options={[{ value: "", label: "Todos" }, { value: "ok", label: "Correcto" }, { value: "denegado", label: "Denegado" }, { value: "error", label: "Error" }]} />
        </div>
        <button type="submit" className="h-9 rounded-md bg-neutral-900 px-4 text-white transition-[background-color,transform] hover:bg-neutral-800 active:scale-[0.97]">
          Filtrar
        </button>
      </form>
      {rows.length === 0 ? (
        <p className="rounded-lg border border-dashed border-neutral-300 p-6 text-center text-sm text-neutral-500">No hay pedidos registrados con esos filtros.</p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-neutral-200">
          <table className="min-w-full text-sm">
            <thead className="bg-neutral-50 text-left text-xs uppercase tracking-wide text-neutral-500">
              <tr>
                {["Fecha", "Persona", "Herramienta", "Resultado", "Filas", "ms", "IP"].map((h) => (
                  <th key={h} className="px-3 py-2 font-medium">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-100">
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="px-3 py-2 whitespace-nowrap">{fmt(r.fecha)}</td>
                  <td className="px-3 py-2">{r.persona}</td>
                  <td className="px-3 py-2 font-mono text-xs">
                    {r.herramienta}
                    {r.salud ? <span className="ml-2 rounded bg-amber-100 px-1.5 py-0.5 font-sans text-[10px] font-medium text-amber-800">salud</span> : null}
                  </td>
                  <td className="px-3 py-2">{RESULT_LABEL[r.resultado]}</td>
                  <td className="px-3 py-2 tabular-nums">{r.filas}</td>
                  <td className="px-3 py-2 tabular-nums">{r.ms}</td>
                  <td className="px-3 py-2 text-xs text-neutral-500">{r.ip ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
