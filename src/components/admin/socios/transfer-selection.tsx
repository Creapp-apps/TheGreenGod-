"use client";

import { createContext, useContext, useMemo, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { ArrowRightLeft, Loader2, X } from "lucide-react";
import { Checkbox } from "@/components/admin/ui/checkbox";
import { Select } from "@/components/admin/ui/select";
import { transferPatients } from "@/app/admin/socios/transfer-actions";

type Doctor = { id: string; full_name: string };
type Ctx = {
  doctors: Doctor[];
  treating: Record<string, string | null>;
  visibleIds: string[];
  selected: Set<string>;
  toggle: (id: string) => void;
  setMany: (ids: string[]) => void;
  clear: () => void;
};
const C = createContext<Ctx | null>(null);

/** Rodea la lista de socios: guarda la selección y la comparten las casillas de cada fila y la barra de traslado. */
export function TransferProvider({ doctors, treating, visibleIds, children }: { doctors: Doctor[]; treating: Record<string, string | null>; visibleIds: string[]; children: ReactNode }) {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const value = useMemo<Ctx>(
    () => ({
      doctors,
      treating,
      visibleIds,
      selected,
      toggle: (id) => setSelected((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; }),
      setMany: (ids) => setSelected(new Set(ids)),
      clear: () => setSelected(new Set()),
    }),
    [doctors, treating, visibleIds, selected],
  );
  return <C.Provider value={value}>{children}</C.Provider>;
}

export function RowCheck({ id, name }: { id: string; name: string }) {
  const c = useContext(C);
  if (!c) return null;
  return (
    <div className="relative z-10 shrink-0">
      <Checkbox checked={c.selected.has(id)} onChange={() => c.toggle(id)} aria-label={`Seleccionar a ${name}`} />
    </div>
  );
}

const ERRORS: Record<string, string> = {
  datos_invalidos: "La selección no es válida.",
  medico_invalido: "Elegí un médico activo.",
  demasiados: "Son demasiados pacientes juntos (máximo 500). Hacelo en dos tandas.",
  migracion_pendiente: "Falta aplicar la migración 0079 en la base de datos.",
  error: "No se pudo completar el traslado. Probá de nuevo.",
};

/** Barra para seleccionar pacientes (todos, o los de un médico) y trasladarlos a otro con confirmación. */
export function TransferBar() {
  const c = useContext(C);
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [to, setTo] = useState("");
  const [from, setFrom] = useState("");
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  if (!c) return null;
  const n = c.selected.size;
  const nameOf = (id: string) => c.doctors.find((d) => d.id === id)?.full_name ?? "";
  const doctorOptions = [{ value: "", label: "Elegí un médico" }, ...c.doctors.map((d) => ({ value: d.id, label: d.full_name }))];

  function pickFrom(v: string) {
    setFrom(v);
    c!.setMany(v ? c!.visibleIds.filter((id) => c!.treating[id] === v) : []);
  }
  function submit() {
    setError(null);
    start(async () => {
      const r = await transferPatients([...c!.selected], to);
      if (!r.ok) return setError(ERRORS[r.error] ?? ERRORS.error);
      setDone(
        `Se trasladaron ${r.moved} pacientes a ${nameOf(to)}` +
          (r.cases ? `, ${r.cases} trámites` : "") +
          (r.appointments ? ` y ${r.appointments} turnos futuros` : "") +
          "." +
          (r.failed || r.appointmentsFailed ? ` No se pudieron pasar ${r.failed} pacientes y ${r.appointmentsFailed} turnos (por ejemplo, por choque de horario): revisalos a mano.` : ""),
      );
      c!.clear();
      setOpen(false);
      setTo("");
      router.refresh();
    });
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-neutral-200/70 bg-white p-3 shadow-sm">
        <span className="inline-flex items-center gap-1.5 text-sm font-medium text-neutral-700">
          <ArrowRightLeft className="size-4" aria-hidden="true" /> Trasladar pacientes
        </span>
        <div className="w-56">
          <Select size="sm" value={from} onChange={pickFrom} options={[{ value: "", label: "Seleccionar los de…" }, ...c.doctors.map((d) => ({ value: d.id, label: d.full_name }))]} aria-label="Seleccionar los pacientes de un médico" />
        </div>
        <button type="button" onClick={() => c.setMany(c.visibleIds)} className="rounded-lg border border-neutral-300 px-3 py-1.5 text-sm hover:bg-neutral-50">
          Todos los de la lista
        </button>
        {n > 0 && (
          <>
            <button type="button" onClick={() => { c.clear(); setFrom(""); }} className="rounded-lg px-3 py-1.5 text-sm text-neutral-500 hover:bg-neutral-100">
              Limpiar
            </button>
            <button type="button" onClick={() => setOpen(true)} className="ml-auto rounded-xl bg-neutral-900 px-4 py-2 text-sm font-medium text-white hover:bg-neutral-800">
              Trasladar {n} {n === 1 ? "paciente" : "pacientes"}…
            </button>
          </>
        )}
      </div>
      {done && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-900">{done}</p>}

      <AnimatePresence>
        {open && (
          <div className="fixed inset-0 z-[80] flex items-center justify-center p-4">
            <motion.div aria-hidden="true" className="absolute inset-0 bg-black/40" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => !pending && setOpen(false)} />
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-label="Trasladar pacientes"
              initial={{ opacity: 0, y: 32, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 16, scale: 0.98 }}
              transition={{ type: "spring", stiffness: 280, damping: 28 }}
              className="relative w-full max-w-md space-y-4 rounded-2xl bg-white p-6 shadow-2xl"
            >
              <button type="button" onClick={() => setOpen(false)} disabled={pending} className="absolute right-3 top-3 rounded-lg p-1.5 text-neutral-500 hover:bg-neutral-100" aria-label="Cerrar">
                <X className="size-4" />
              </button>
              <h2 className="text-lg font-semibold">Trasladar {n} {n === 1 ? "paciente" : "pacientes"}</h2>
              <div className="space-y-1.5">
                <label className="text-sm font-medium">Pasan a</label>
                <Select value={to} onChange={setTo} options={doctorOptions} aria-label="Médico que los recibe" />
              </div>
              <ul className="space-y-1 rounded-xl bg-amber-50 p-3 text-sm text-amber-950">
                <li>El médico actual <strong>deja de verlos por completo</strong>.</li>
                <li>El nuevo médico ve toda la historia ya escrita, con fecha, hora y nombre de quien la escribió.</li>
                <li>Pasan también los trámites REPROCANN abiertos y los turnos futuros.</li>
                <li>Los turnos ya atendidos y los trámites cerrados quedan en el historial de quien los hizo.</li>
              </ul>
              {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setOpen(false)} disabled={pending} className="rounded-xl border border-neutral-300 px-4 py-2 text-sm hover:bg-neutral-50">
                  Cancelar
                </button>
                <button type="button" onClick={submit} disabled={pending || !to} className="inline-flex items-center gap-2 rounded-xl bg-neutral-900 px-4 py-2 text-sm font-medium text-white hover:bg-neutral-800 disabled:opacity-50">
                  {pending && <Loader2 className="size-4 animate-spin" aria-hidden="true" />}
                  Confirmar traslado
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
