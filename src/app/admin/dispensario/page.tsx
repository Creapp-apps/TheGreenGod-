import Link from "next/link";
import { FileText, Package } from "lucide-react";
import { getClubTz, monthStartUtc } from "@/lib/time/zone";
import { formatQuantity, formatTicketNumber, formatTotals, sumByUnit } from "@/lib/dispensario/dispensation";
import { NewDispensationDialog } from "@/components/admin/dispensario/new-dispensation-dialog";
import { VoidButton } from "@/components/admin/dispensario/void-button";
import { listDispensations, listStrainOptions, searchMembers } from "./actions";

export const dynamic = "force-dynamic";

export default async function DispensarioPage({ searchParams }: { searchParams: Promise<{ socio?: string }> }) {
  const { socio } = await searchParams;
  const tz = await getClubTz();
  const [rows, strains] = await Promise.all([listDispensations({ memberId: socio, limit: 200 }), listStrainOptions()]);
  const from = (await monthStartUtc(new Date(), tz)).getTime();
  const monthRows = rows.filter((r) => Date.parse(r.dispensed_at) >= from);
  const filterName = socio ? rows[0]?.member_name : null;
  // Con filtro de socio, el diálogo ya arranca con ese socio elegido.
  const initialMember = socio && rows[0] ? (await searchMembers(rows[0].member_dni))[0] ?? null : null;
  const fmt = new Intl.DateTimeFormat("es-AR", { timeZone: tz, dateStyle: "short", timeStyle: "short" });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-lg font-semibold">Dispensario</h1>
          <p className="text-sm text-neutral-500">
            {filterName ? (
              <>
                Dispensas de <strong>{filterName}</strong> · <Link href="/admin/dispensario" className="underline">ver todas</Link>
              </>
            ) : (
              "Registro interno de lo que se entrega a cada socio, con su comprobante."
            )}
          </p>
        </div>
        <NewDispensationDialog strains={strains} initialMember={initialMember} />
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        <div className="rounded-xl border border-neutral-200 bg-white p-4">
          <p className="text-sm text-neutral-500">Dispensado este mes</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums">{formatTotals(sumByUnit(monthRows))}</p>
        </div>
        <div className="rounded-xl border border-neutral-200 bg-white p-4">
          <p className="text-sm text-neutral-500">Dispensas este mes</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums">{monthRows.filter((r) => !r.voided_at).length}</p>
        </div>
        <div className="col-span-2 rounded-xl border border-neutral-200 bg-white p-4 lg:col-span-1">
          <p className="text-sm text-neutral-500">Total {filterName ? "del socio" : "acumulado (listado)"}</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums">{formatTotals(sumByUnit(rows))}</p>
        </div>
      </div>

      {rows.length === 0 ? (
        <div className="flex flex-col items-center rounded-xl border border-dashed border-neutral-300 p-12 text-center">
          <Package className="size-8 text-neutral-400" strokeWidth={1.5} />
          <p className="mt-3 text-sm font-medium">Todavía no hay dispensas registradas</p>
          <p className="mt-1 max-w-sm text-sm text-neutral-500">Registrá la primera con “Nueva dispensa”: se genera el comprobante en PDF al instante.</p>
        </div>
      ) : (
        <ul className="tgg-stagger divide-y divide-neutral-200 rounded-xl border border-neutral-200 bg-white">
          {rows.map((r) => (
            <li key={r.id} className={`flex flex-wrap items-center gap-4 p-4 ${r.voided_at ? "bg-neutral-50 text-neutral-500" : ""}`}>
              <div className="w-20 shrink-0">
                <p className="text-xs text-neutral-500">N°</p>
                <p className="font-mono text-sm font-medium">{formatTicketNumber(r.ticket_number)}</p>
              </div>
              <div className="min-w-0 flex-1">
                <p className={`flex flex-wrap items-center gap-2 font-medium ${r.voided_at ? "line-through" : ""}`}>
                  <Link href={`/admin/dispensario?socio=${r.member_id}`} className="hover:underline">{r.member_name}</Link>
                  {r.voided_at && <span className="rounded bg-red-100 px-1.5 py-0.5 text-[10px] font-medium text-red-800 no-underline">Anulada</span>}
                </p>
                <p className="truncate text-sm text-neutral-500">
                  {r.strain_name} · {r.product} · {fmt.format(new Date(r.dispensed_at))}
                  {r.void_reason ? ` · Motivo: ${r.void_reason}` : ""}
                </p>
              </div>
              <p className="text-lg font-semibold tabular-nums">{formatQuantity(r.quantity, r.unit)}</p>
              <div className="flex items-center gap-2">
                <a href={`/admin/dispensario/${r.id}/ticket`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-md border border-neutral-300 px-2.5 py-1 text-xs hover:bg-neutral-100">
                  <FileText className="size-3" /> Comprobante
                </a>
                {!r.voided_at && <VoidButton id={r.id} ticket={formatTicketNumber(r.ticket_number)} />}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
