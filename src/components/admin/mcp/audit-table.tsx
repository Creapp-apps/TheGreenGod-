import { RESULT_LABEL, fmt, type AuditView } from "./labels";

export function AuditTable({ rows, people, showPerson, filters }: { rows: AuditView[]; people: { id: string; name: string }[]; showPerson: boolean; filters: { persona?: string; herramienta?: string; resultado?: string } }) {
  return (
    <div className="space-y-3">
      <form method="get" className="flex flex-wrap items-end gap-2 text-sm">
        {showPerson ? (
          <label className="grid gap-1">
            <span className="text-xs text-neutral-500">Persona</span>
            <select name="persona" defaultValue={filters.persona ?? ""} className="rounded-md border border-neutral-300 px-2 py-1.5">
              <option value="">Todas</option>
              {people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <label className="grid gap-1">
          <span className="text-xs text-neutral-500">Herramienta</span>
          <input name="herramienta" defaultValue={filters.herramienta ?? ""} placeholder="turnos_listar" className="rounded-md border border-neutral-300 px-2 py-1.5" />
        </label>
        <label className="grid gap-1">
          <span className="text-xs text-neutral-500">Resultado</span>
          <select name="resultado" defaultValue={filters.resultado ?? ""} className="rounded-md border border-neutral-300 px-2 py-1.5">
            <option value="">Todos</option>
            <option value="ok">Correcto</option>
            <option value="denegado">Denegado</option>
            <option value="error">Error</option>
          </select>
        </label>
        <button type="submit" className="rounded-md bg-neutral-900 px-3 py-1.5 text-white">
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
