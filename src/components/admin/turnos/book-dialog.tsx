"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { X } from "lucide-react";
import { bookAppointment, searchContacts, type ContactHit } from "@/app/admin/turnos/actions";
import type { Slot } from "@/lib/turnos/slots";
import { AnimatedModal } from "@/components/admin/ui/animated-modal";
import { errorMessage, formatDay, slotLabel } from "./helpers";

const input = "w-full rounded-md border border-neutral-300 px-3 py-1.5 text-sm outline-none focus:border-neutral-900";

/** Cuerpo del formulario de reserva (compartido por "Reservar turno" y "Nuevo turno"). */
export function BookForm({
  doctorId,
  doctorName,
  slot,
  tz,
  onClose,
  onBack,
  onBusy,
}: {
  doctorId: string;
  doctorName: string;
  slot: Slot;
  tz: string;
  /** Cierra con animación el modal que lo contiene. */
  onClose: () => void;
  /** Si se pasa, aparece "Cambiar horario" (volver a elegir fecha y hora). */
  onBack?: () => void;
  onBusy?: (busy: boolean) => void;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  useEffect(() => {
    onBusy?.(pending);
  }, [pending, onBusy]);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<ContactHit[]>([]);
  const [chosen, setChosen] = useState<ContactHit | null>(null);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [leadId, setLeadId] = useState("");
  const [memberId, setMemberId] = useState("");
  const [meetingUrl, setMeetingUrl] = useState("");
  const [notes, setNotes] = useState("");

  async function search(value: string) {
    setQ(value);
    setHits(value.trim().length >= 2 ? await searchContacts(value) : []);
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!chosen && !name.trim() && !email.trim() && !phone.trim()) {
      setError("Elegí un contacto o completá nombre, email o teléfono.");
      return;
    }
    const durationMin = Math.round((Date.parse(slot.ends_at) - Date.parse(slot.starts_at)) / 60_000);
    start(async () => {
      const res = await bookAppointment({
        doctorId,
        startsAt: slot.starts_at,
        durationMin,
        contact: chosen
          ? { contactId: chosen.id }
          : { display_name: name, email, phone },
        leadId: leadId.trim() || undefined,
        memberId: memberId.trim() || undefined,
        meeting_url: meetingUrl.trim() || undefined,
        notes: notes.trim() || undefined,
      });
      if (!res.ok) {
        setError(errorMessage(res.error));
        // Si el horario se ocupó o quedó inválido, refrescar la agenda.
        if (res.error === "slot_ocupado" || res.error === "slot_invalido") router.refresh();
        return;
      }
      router.refresh();
      onClose();
    });
  }

  return (
      <form onSubmit={submit} className="space-y-4 p-6">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold">Reservar turno</h2>
          <button type="button" onClick={onClose} aria-label="Cerrar" className="rounded-md p-1 hover:bg-neutral-100">
            <X className="size-4" />
          </button>
        </div>
        <p className="text-sm text-neutral-600">
          {doctorName} · <span className="capitalize">{formatDay(slot.starts_at, tz)}</span> ·{" "}
          {slotLabel(slot.starts_at, slot.ends_at, tz)}
          {onBack && (
            <button type="button" onClick={onBack} className="ml-2 text-xs underline hover:text-neutral-900">
              Cambiar horario
            </button>
          )}
        </p>

        {chosen ? (
          <div className="flex items-center justify-between rounded-md bg-neutral-100 px-3 py-2 text-sm">
            <span>{chosen.display_name || chosen.email || chosen.phone}</span>
            <button type="button" onClick={() => setChosen(null)} className="text-xs underline">
              Cambiar
            </button>
          </div>
        ) : (
          <div className="space-y-2">
            <input value={q} onChange={(e) => search(e.target.value)} placeholder="Buscar contacto existente" className={input} />
            {hits.length > 0 && (
              <ul className="divide-y divide-neutral-200 rounded-md border border-neutral-200">
                {hits.map((h) => (
                  <li key={h.id}>
                    <button type="button" onClick={() => setChosen(h)} className="w-full px-3 py-2 text-left text-sm hover:bg-neutral-100">
                      {h.display_name || "Sin nombre"}
                      <span className="ml-2 text-xs text-neutral-500">{h.email || h.phone}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <p className="text-xs text-neutral-500">O cargá uno nuevo:</p>
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Nombre" className={input} />
            <div className="grid grid-cols-2 gap-2">
              <input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email" type="email" className={input} />
              <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="Teléfono" className={input} />
            </div>
          </div>
        )}

        <div className="grid grid-cols-2 gap-2">
          <input value={leadId} onChange={(e) => setLeadId(e.target.value)} placeholder="ID de lead (opcional)" className={input} />
          <input value={memberId} onChange={(e) => setMemberId(e.target.value)} placeholder="ID de socio (opcional)" className={input} />
        </div>
        <input value={meetingUrl} onChange={(e) => setMeetingUrl(e.target.value)} placeholder="Link de videollamada (opcional)" className={input} />
        <textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Notas (opcional)" rows={2} className={input} />

        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-md border border-neutral-300 px-3 py-2 text-sm hover:bg-neutral-100">
            Cancelar
          </button>
          <button type="submit" disabled={pending} className="rounded-md bg-neutral-900 px-3 py-2 text-sm font-medium text-white hover:bg-neutral-800 disabled:opacity-50">
            {pending ? "Reservando..." : "Reservar"}
          </button>
        </div>
      </form>
  );
}

export function BookDialog({
  doctorId,
  doctorName,
  slot,
  tz,
  onClose,
}: {
  doctorId: string;
  doctorName: string;
  slot: Slot;
  tz: string;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <AnimatedModal onClose={onClose} label="Reservar turno" busy={busy}>
      {(requestClose) => (
        <BookForm doctorId={doctorId} doctorName={doctorName} slot={slot} tz={tz} onClose={requestClose} onBusy={setBusy} />
      )}
    </AnimatedModal>
  );
}
