"use client";

// Respuestas rápidas del chat: lista de plantillas de la ONG; un toque envía el mensaje (con el primer nombre de la persona) por el mismo
// canal del chat. Las plantillas se cargan en Ajustes.

import { useEffect, useState } from "react";
import { Loader2, X } from "lucide-react";
import { PlantillasLista } from "@/components/admin/plantillas-lista";
import { CenterModal } from "@/components/admin/ui/center-modal";
import { getPlantillasBandeja } from "@/app/admin/plantillas-wa/actions";
import type { Plantilla } from "@/lib/whatsapp/plantillas";

export function PlantillasPicker({
  open,
  nombre,
  sending,
  onClose,
  onPick,
}: {
  open: boolean;
  nombre: string | null;
  sending: boolean;
  onClose: () => void;
  /** Recibe el texto ya armado con el nombre. */
  onPick: (texto: string) => void;
}) {
  const [items, setItems] = useState<Plantilla[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!open || items) return;
    let alive = true;
    getPlantillasBandeja().then((p) => alive && setItems(p)).catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, [open, items]);

  return (
    <CenterModal open={open} label="Plantillas de mensajes" busy={sending} maxWidth="max-w-lg" onClose={onClose}>
      <div className="-m-6 flex max-h-[80vh] flex-col">
        <header className="flex items-start justify-between gap-3 border-b border-neutral-100 px-5 py-4">
          <div>
            <h2 className="text-base font-semibold text-neutral-900">Plantillas de mensajes</h2>
            <p className="text-xs text-neutral-500">Un toque y el mensaje se envía a la persona.</p>
          </div>
          <button type="button" onClick={onClose} disabled={sending} aria-label="Cerrar" className="rounded-md p-1 text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900">
            <X className="size-5" aria-hidden="true" />
          </button>
        </header>
        {!items && !failed ? (
          <p className="flex items-center gap-2 px-5 py-6 text-sm text-neutral-500">
            <Loader2 className="size-4 animate-spin" aria-hidden="true" />
            Cargando plantillas…
          </p>
        ) : null}
        {failed ? <p role="alert" className="m-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">No pudimos cargar las plantillas.</p> : null}
        {items && items.length === 0 ? <p className="px-5 py-6 text-sm text-neutral-500">Todavía no hay plantillas.</p> : null}
        {items && items.length > 0 ? <PlantillasLista items={items} nombre={nombre} disabled={sending} onPick={onPick} /> : null}
      </div>
    </CenterModal>
  );
}
