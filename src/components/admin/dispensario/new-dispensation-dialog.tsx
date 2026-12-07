"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { FileText, Loader2, Plus, Search, X } from "lucide-react";
import {
  createDispensation,
  getMemberSummary,
  searchMembers,
  type MemberHit,
  type MemberSummary,
} from "@/app/admin/dispensario/actions";
import { Select } from "@/components/admin/ui/select";
import { formatTotals, PRODUCTS, UNITS, UNIT_LABEL, type Unit } from "@/lib/dispensario/dispensation";

const input =
  "w-full rounded-md border border-neutral-300 bg-white px-3 py-2 text-sm outline-none transition-[border-color,box-shadow] hover:border-neutral-400 focus:border-neutral-900 focus:ring-3 focus:ring-neutral-900/10";

const ERR: Record<string, string> = {
  socio_inactivo: "El socio está inactivo: no se le puede dispensar.",
  socio_no_encontrado: "No encontramos al socio.",
  genetica_no_encontrada: "No encontramos esa genética.",
  error_guardar: "No pudimos registrar la dispensa. Probá de nuevo.",
  datos_invalidos: "Revisá los campos marcados.",
};

function Field({ label, error, children }: { label: string; error?: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <span className="block text-xs font-medium text-neutral-600">{label}</span>
      {children}
      {error && <span className="block text-xs text-red-600">{error}</span>}
    </div>
  );
}

export function NewDispensationDialog({
  strains,
  initialMember,
}: {
  strains: { id: string; name: string }[];
  initialMember?: MemberHit | null;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<MemberHit[]>([]);
  const [member, setMember] = useState<MemberHit | null>(initialMember ?? null);
  const [summary, setSummary] = useState<MemberSummary | null>(null);
  const [strainId, setStrainId] = useState("");
  const [custom, setCustom] = useState("");
  const [product, setProduct] = useState<string>("Flor");
  const [quantity, setQuantity] = useState("");
  const [unit, setUnit] = useState<Unit>("g");
  const [notes, setNotes] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ id: string; ticket: number } | null>(null);
  const seq = useRef(0);

  function reset() {
    setQ(""); setHits([]); setMember(initialMember ?? null); setSummary(null); setStrainId(""); setCustom("");
    setProduct("Flor"); setQuantity(""); setUnit("g"); setNotes(""); setErrors({}); setError(null); setDone(null);
  }
  const close = () => {
    setOpen(false);
    if (done) router.refresh();
    reset();
  };

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !document.querySelector('[role="listbox"]')) close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, done]);

  useEffect(() => {
    if (!member) return;
    let alive = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- limpia el resumen al cambiar de socio
    setSummary(null);
    getMemberSummary(member.id).then((s) => alive && setSummary(s));
    return () => {
      alive = false;
    };
  }, [member]);

  async function search(value: string) {
    setQ(value);
    const n = ++seq.current;
    const r = value.trim().length >= 2 ? await searchMembers(value) : [];
    if (n === seq.current) setHits(r);
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setErrors({});
    if (!member) return setErrors({ member_id: "Elegí un socio." });
    start(async () => {
      const r = await createDispensation({
        member_id: member.id,
        strain_id: strainId || null,
        custom_name: strainId ? null : custom,
        product: product as (typeof PRODUCTS)[number],
        quantity,
        unit,
        notes,
      });
      if (!r.ok || !r.id || !r.ticket) {
        setErrors(r.fieldErrors ?? {});
        setError(ERR[r.error ?? ""] ?? "No pudimos registrar la dispensa.");
        return;
      }
      setDone({ id: r.id, ticket: r.ticket });
    });
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex items-center gap-2 rounded-md bg-neutral-900 px-3 py-2 text-sm font-medium text-white hover:bg-neutral-800"
      >
        <Plus className="size-4" /> Nueva dispensa
      </button>

      {open && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Nueva dispensa"
          className="fixed inset-0 z-[80] flex items-start justify-center overflow-y-auto bg-black/45 p-4"
          onClick={(e) => e.target === e.currentTarget && !pending && close()}
        >
          <div className="w-full max-w-lg space-y-4 rounded-xl bg-white p-5 shadow-xl">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold">{done ? "Dispensa registrada" : "Nueva dispensa"}</h2>
              <button type="button" onClick={close} aria-label="Cerrar" className="rounded-md p-1 hover:bg-neutral-100">
                <X className="size-4" />
              </button>
            </div>

            {done ? (
              <div className="space-y-4 text-center">
                <p className="text-sm text-neutral-600">
                  Se registró la dispensa a <strong>{member?.name}</strong>. Comprobante N° {String(done.ticket).padStart(6, "0")}.
                </p>
                <div className="flex flex-col gap-2 sm:flex-row sm:justify-center">
                  <a
                    href={`/admin/dispensario/${done.id}/ticket`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center justify-center gap-2 rounded-md bg-neutral-900 px-4 py-2 text-sm font-medium text-white hover:bg-neutral-800"
                  >
                    <FileText className="size-4" /> Ver comprobante
                  </a>
                  <a
                    href={`/admin/dispensario/${done.id}/ticket?descargar=1`}
                    className="inline-flex items-center justify-center rounded-md border border-neutral-300 px-4 py-2 text-sm hover:bg-neutral-100"
                  >
                    Descargar PDF
                  </a>
                  <button type="button" onClick={() => { const m = member; reset(); setMember(m); }} className="rounded-md border border-neutral-300 px-4 py-2 text-sm hover:bg-neutral-100">
                    Otra dispensa
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={submit} className="space-y-4" noValidate>
                {member ? (
                  <div className="space-y-1 rounded-lg bg-neutral-100 p-3 text-sm">
                    <div className="flex items-center justify-between">
                      <span className="font-medium">{member.name} <span className="font-normal text-neutral-500">· DNI {member.dni}</span></span>
                      {!initialMember && (
                        <button type="button" onClick={() => { setMember(null); setSummary(null); }} className="text-xs underline">Cambiar</button>
                      )}
                    </div>
                    {member.status !== "activo" && (
                      <p className="text-xs text-red-700">
                        {member.status === "en_alta" ? "Socio en alta: todavía no completó su incorporación, no se le puede dispensar." : "Socio inactivo: no se le puede dispensar."}
                      </p>
                    )}
                    <p className="text-xs text-neutral-600">
                      {summary
                        ? `Este mes: ${formatTotals(summary.month)} · Total: ${formatTotals(summary.total)} (${summary.count} dispensas)`
                        : "Cargando acumulados…"}
                    </p>
                  </div>
                ) : (
                  <Field label="Socio *" error={errors.member_id}>
                    <div className="relative">
                      <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-neutral-400" />
                      <input value={q} onChange={(e) => search(e.target.value)} placeholder="Buscar por nombre o DNI" className={`${input} pl-9`} autoFocus />
                    </div>
                    {hits.length > 0 && (
                      <ul className="divide-y divide-neutral-200 rounded-md border border-neutral-200">
                        {hits.map((h) => (
                          <li key={h.id}>
                            <button type="button" onClick={() => { setMember(h); setHits([]); }} className="flex w-full items-center justify-between px-3 py-2 text-left text-sm hover:bg-neutral-100">
                              <span>{h.name}</span>
                              <span className="text-xs text-neutral-500">DNI {h.dni}{h.status === "en_alta" ? " · en alta" : h.status !== "activo" ? " · inactivo" : ""}</span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </Field>
                )}

                <Field label="Genética" error={errors.strain_id}>
                  <Select
                    value={strainId}
                    onChange={setStrainId}
                    placeholder="Elegí una genética"
                    options={[{ value: "", label: "Otro producto (escribirlo abajo)" }, ...strains.map((s) => ({ value: s.id, label: s.name }))]}
                  />
                </Field>
                {!strainId && (
                  <Field label="Producto" error={errors.custom_name}>
                    <input value={custom} onChange={(e) => setCustom(e.target.value)} placeholder="Ej.: Aceite CBD 5 %" className={input} />
                  </Field>
                )}

                <div className="grid grid-cols-3 gap-3">
                  <Field label="Presentación">
                    <Select value={product} onChange={setProduct} options={PRODUCTS.map((p) => ({ value: p, label: p }))} />
                  </Field>
                  <Field label="Cantidad *" error={errors.quantity}>
                    <input value={quantity} onChange={(e) => setQuantity(e.target.value)} inputMode="decimal" placeholder="0" className={input} />
                  </Field>
                  <Field label="Unidad">
                    <Select value={unit} onChange={(v) => setUnit(v as Unit)} options={UNITS.map((u) => ({ value: u, label: UNIT_LABEL[u] }))} />
                  </Field>
                </div>

                <Field label="Observaciones">
                  <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} className={input} />
                </Field>

                {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
                <div className="flex justify-end gap-2">
                  <button type="button" onClick={close} disabled={pending} className="rounded-md border border-neutral-300 px-3 py-2 text-sm hover:bg-neutral-100">Cancelar</button>
                  <button type="submit" disabled={pending || member?.status === "inactivo"} className="flex items-center gap-2 rounded-md bg-neutral-900 px-4 py-2 text-sm font-medium text-white hover:bg-neutral-800 disabled:opacity-60">
                    {pending && <Loader2 className="size-4 animate-spin" />}
                    Registrar y generar comprobante
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </>
  );
}
