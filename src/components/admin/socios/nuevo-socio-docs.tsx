"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Check, Loader2 } from "lucide-react";
import { updateNotes } from "@/app/admin/incorporacion/actions";
import { cn } from "@/lib/utils";
import { empezarCargaManual, getCargaManual, guardarDatosManual, type DatosManual } from "@/app/admin/incorporacion/manual-actions";
import type { CardRequestData } from "@/lib/incorporacion/request-data";
import { RequestData } from "@/components/admin/incorporacion/request-data";
import { ConvertDialog } from "@/components/admin/socios/convert-dialog";

/**
 * «Nuevo socio», paso 1: los documentos. Se suben todos (la IA los lee y completa los datos, incluido el nombre del DNI) y recién
 * después se arma el legajo. Para corregir algo se vuelve a subir el documento: todo sale de esta carga inicial.
 */
type Tab = "docs" | "datos" | "notas";
const TAB_LABEL: Record<Tab, string> = { docs: "Documentos", datos: "Datos", notas: "Notas" };
// Lo mínimo para armar el legajo y los documentos de firma; teléfono, email y código se piden en el legajo si faltan.
const FALTAN_MIN: { key: keyof DatosManual; label: string }[] = [
  { key: "nombre", label: "nombre y apellido" }, { key: "dni", label: "DNI" }, { key: "fecha_nacimiento", label: "fecha de nacimiento" },
  { key: "domicilio", label: "domicilio" }, { key: "localidad", label: "localidad" }, { key: "provincia", label: "provincia" },
];

export function NuevoSocioDocs() {
  const router = useRouter();
  const [card, setCard] = useState<{ cardId: string; leadId: string } | null>(null);
  const [data, setData] = useState<CardRequestData | null>(null);
  const [nombre, setNombre] = useState<string | null>(null);
  const [valores, setValores] = useState<DatosManual | null>(null);
  const [notas, setNotas] = useState("");
  const [version, setVersion] = useState(0);
  const [tab, setTab] = useState<Tab>("docs");
  const [error, setError] = useState<string | null>(null);
  const [armar, setArmar] = useState(false);
  const started = useRef(false);

  const load = useCallback(async (cardId: string) => {
    const r = await getCargaManual(cardId);
    if (!r) return setError("No pudimos cargar la ficha. Recargá la página.");
    setData(r.data);
    setNombre(r.nombre);
    setValores(r.valores);
    setNotas((n) => (n === "" ? r.notas : n));
    setVersion((x) => x + 1);
  }, []);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    empezarCargaManual()
      .then(async (r) => {
        if (!r.ok) return setError("No pudimos empezar la carga. Probá de nuevo.");
        setCard({ cardId: r.cardId, leadId: r.leadId });
        await load(r.cardId);
      })
      .catch(() => setError("No pudimos empezar la carga. Probá de nuevo."));
  }, [load]);

  const dniOk = !!data?.docs.some((d) => d.kind === "dni_frente" && d.ok);
  const faltan = valores ? FALTAN_MIN.filter((c) => !valores[c.key].trim()).map((c) => c.label) : [];
  const subidos = data?.docs.filter((d) => d.ok && d.kind !== "solicitud_alta").length ?? 0;

  return (
    <div className="space-y-5">
      <ol aria-label="Pasos" className="flex flex-wrap gap-1.5">
        <li className="flex items-center gap-1.5 rounded-full border border-neutral-900 bg-neutral-900 px-3 py-1.5 text-xs font-medium text-white"><span className="tabular-nums">1</span> Documentos</li>
        <li className="flex items-center gap-1.5 rounded-full border border-neutral-200 px-3 py-1.5 text-xs text-neutral-500"><span className="tabular-nums">2</span> Armar legajo</li>
      </ol>
      <p className="text-sm text-neutral-500">
        Subí los documentos: la IA los lee y completa la pestaña Datos. Revisá y corregí a mano lo que falte, sumá notas si hace falta y con todo en regla armás el legajo.
      </p>

      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      {!error && (!card || !data) && (
        <p className="flex items-center gap-2 text-sm text-neutral-500"><Loader2 className="size-4 animate-spin" aria-hidden /> Preparando la carga…</p>
      )}

      {card && data && (
        <>
          {nombre && (
            <p className="flex items-center gap-1.5 text-sm font-medium text-emerald-800">
              <Check className="size-4" aria-hidden /> {nombre}
            </p>
          )}
          <div role="tablist" aria-label="Secciones de la ficha" className="flex gap-1 border-b border-neutral-200">
            {(Object.keys(TAB_LABEL) as Tab[]).map((t) => (
              <button
                key={t}
                type="button"
                role="tab"
                aria-selected={tab === t}
                onClick={() => setTab(t)}
                className={cn("relative px-3 py-2 text-sm font-medium transition-colors", tab === t ? "text-neutral-900" : "text-neutral-500 hover:text-neutral-800")}
              >
                {TAB_LABEL[t]}
                {t === "docs" && <span className="ml-1.5 rounded-full bg-neutral-100 px-1.5 py-0.5 text-[11px] tabular-nums text-neutral-600">{subidos}</span>}
                {t === "datos" && faltan.length > 0 && <span className="ml-1.5 rounded-full bg-amber-100 px-1.5 py-0.5 text-[11px] tabular-nums text-amber-800">{faltan.length}</span>}
                {tab === t && <span className="absolute inset-x-1 -bottom-px h-0.5 rounded-full bg-neutral-900" />}
              </button>
            ))}
          </div>
          <div role="tabpanel" className="rounded-xl border border-neutral-200 p-4">
            {tab === "docs" && <RequestData key={card.cardId} cardId={card.cardId} initial={data} part="docs" onUploaded={() => void load(card.cardId)} phone={null} sinChat />}
            {tab === "datos" && valores && <DatosForm key={version} cardId={card.cardId} inicial={valores} faltan={faltan} onSaved={() => void load(card.cardId)} />}
            {tab === "notas" && <NotasForm cardId={card.cardId} inicial={notas} />}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-neutral-100 pt-4">
            <p className="text-xs text-neutral-500">{!dniOk ? "Empezá por el DNI: de ahí sale el nombre y la mayoría de los datos." : faltan.length ? `Falta en Datos: ${faltan.join(", ")}.` : "Todo en orden: ya podés armar el legajo."}</p>
            <button
              type="button"
              disabled={!dniOk}
              onClick={() => setArmar(true)}
              className="flex items-center gap-1.5 rounded-md bg-neutral-900 px-4 py-2 text-sm font-medium text-white hover:bg-neutral-800 disabled:opacity-50"
            >
              Continuar: armar legajo <ArrowRight className="size-4" />
            </button>
          </div>
        </>
      )}

      {armar && card && (
        <ConvertDialog leadId={card.leadId} cardId={card.cardId} onClose={() => setArmar(false)} onDone={() => router.push(`/admin/incorporacion?abrir=${card.cardId}`)} />
      )}
    </div>
  );
}

const CAMPOS: { grupo: string; items: { key: keyof DatosManual; label: string; type?: string; wide?: boolean; placeholder?: string }[] }[] = [
  { grupo: "Personales", items: [
    { key: "nombre", label: "Nombre y apellido", wide: true }, { key: "dni", label: "DNI" }, { key: "fecha_nacimiento", label: "Fecha de nacimiento", type: "date" },
    { key: "telefono", label: "Teléfono", type: "tel", placeholder: "5491155551234" }, { key: "email", label: "Email", type: "email" },
  ] },
  { grupo: "Domicilio", items: [
    { key: "domicilio", label: "Calle y número", wide: true }, { key: "localidad", label: "Localidad" }, { key: "provincia", label: "Provincia" },
  ] },
  { grupo: "REPROCANN y médico", items: [
    { key: "codigo_vinculacion", label: "Código de vinculación" }, { key: "medico_tratante", label: "Médico tratante" }, { key: "medico_matricula", label: "Matrícula" },
    { key: "diagnostico", label: "Diagnóstico", wide: true },
  ] },
];
const input = "h-10 w-full rounded-md border border-neutral-200 bg-white px-3 text-sm outline-none focus:border-neutral-400";

/** Datos de la persona, editables: la IA los completa al subir los documentos y acá se corrige o se suma lo que falte. */
function DatosForm({ cardId, inicial, faltan, onSaved }: { cardId: string; inicial: DatosManual; faltan: string[]; onSaved: () => void }) {
  const [v, setV] = useState(inicial);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const dirty = (Object.keys(v) as (keyof DatosManual)[]).some((k) => v[k] !== inicial[k]);

  async function guardar() {
    setSaving(true);
    setMsg(null);
    const r = await guardarDatosManual(cardId, v);
    setSaving(false);
    if (!r.ok) return setMsg({ ok: false, text: r.error });
    setMsg({ ok: true, text: "Datos guardados." });
    onSaved();
  }

  return (
    <div className="space-y-5">
      {CAMPOS.map((g) => (
        <section key={g.grupo} className="space-y-2">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-neutral-400">{g.grupo}</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            {g.items.map((f) => (
              <label key={f.key} className={cn("block space-y-1", f.wide && "sm:col-span-2")}>
                <span className="text-xs font-medium text-neutral-600">{f.label}</span>
                <input type={f.type ?? "text"} className={input} value={v[f.key]} placeholder={f.placeholder} onChange={(e) => setV((p) => ({ ...p, [f.key]: e.target.value }))} />
              </label>
            ))}
          </div>
        </section>
      ))}
      {faltan.length > 0 && <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900"><span className="font-semibold">Sin completar:</span> {faltan.join(", ")}.</p>}
      <div className="flex items-center gap-3">
        <button type="button" onClick={guardar} disabled={saving || !dirty} className="flex items-center gap-1.5 rounded-md bg-neutral-900 px-4 py-2 text-sm font-medium text-white hover:bg-neutral-800 disabled:opacity-50">
          {saving && <Loader2 className="size-4 animate-spin" aria-hidden />} Guardar datos
        </button>
        {msg && <p role={msg.ok ? "status" : "alert"} className={cn("text-sm", msg.ok ? "text-emerald-700" : "text-red-600")}>{msg.text}</p>}
      </div>
    </div>
  );
}

function NotasForm({ cardId, inicial }: { cardId: string; inicial: string }) {
  const [notes, setNotes] = useState(inicial);
  const [saved, setSaved] = useState(inicial);
  const [status, setStatus] = useState<string | null>(null);
  async function guardar() {
    if (notes.trim() === saved.trim()) return;
    const r = await updateNotes(cardId, notes);
    if (r.ok) setSaved(notes);
    setStatus(r.ok ? "Notas guardadas." : "No pudimos guardar las notas.");
  }
  return (
    <label className="block space-y-1">
      <span className="text-xs font-medium text-neutral-600">Notas (se guardan al salir del campo)</span>
      <textarea className="w-full rounded-md border border-neutral-200 bg-white px-3 py-2 text-sm outline-none focus:border-neutral-400" rows={5} maxLength={2000} value={notes} onChange={(e) => setNotes(e.target.value)} onBlur={guardar} />
      {status && <span role="status" className="text-xs text-neutral-500">{status}</span>}
    </label>
  );
}
