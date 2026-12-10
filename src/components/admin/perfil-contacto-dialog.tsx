"use client";

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { getPerfilContacto, type PerfilContacto } from "@/app/admin/conversation-actions";
import { AnimatedModal } from "@/components/admin/ui/animated-modal";
import { WhatsappButton } from "@/components/admin/whatsapp-button";
import { statusLabel } from "@/lib/leads/labels";

/** Perfil de la persona del chat: teléfono, mail, canal y estado, con acceso directo a su WhatsApp. */
export function PerfilContactoDialog({ conversationId, name, onClose }: { conversationId: string; name: string; onClose: () => void }) {
  const [perfil, setPerfil] = useState<PerfilContacto | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let alive = true;
    getPerfilContacto(conversationId)
      .then((r) => alive && (r.ok ? setPerfil(r.perfil) : setError(true)))
      .catch(() => alive && setError(true));
    return () => {
      alive = false;
    };
  }, [conversationId]);

  const row = (label: string, value: string | null) => (
    <div className="grid grid-cols-[7rem_1fr] gap-3 px-3 py-2">
      <dt className="text-neutral-500">{label}</dt>
      <dd className="break-all">{value ?? <span className="text-neutral-400">Sin cargar</span>}</dd>
    </div>
  );

  return (
    <AnimatedModal onClose={onClose} label={`Perfil de ${name}`}>
      {(close) => (
        <div className="space-y-4 p-5">
          <div className="flex items-start justify-between gap-3">
            <h2 className="text-base font-semibold">Perfil de {name}</h2>
            <button type="button" onClick={() => close()} className="rounded-md px-2 py-1 text-sm hover:bg-neutral-100">
              Cerrar
            </button>
          </div>
          {!perfil && !error && (
            <p className="flex items-center gap-2 text-sm text-neutral-500">
              <Loader2 className="size-4 animate-spin" aria-hidden="true" /> Cargando…
            </p>
          )}
          {error && <p role="alert" className="text-sm text-red-700">No se pudo leer el perfil.</p>}
          {perfil && (
            <>
              <dl className="divide-y divide-neutral-100 rounded-md border border-neutral-200 text-sm">
                {row("Nombre", perfil.nombre)}
                {row("Canal", perfil.canal === "instagram" ? "Instagram" : perfil.canal === "whatsapp" ? "WhatsApp" : perfil.canal)}
                {perfil.handle ? row("Usuario", perfil.handle) : null}
                {row("Teléfono", perfil.telefono)}
                {row("Email", perfil.email)}
                {row("Estado", perfil.estado ? statusLabel(perfil.estado) : null)}
                {row("Declaración Jurada", perfil.djFirmada ? "Firmada" : "Sin firmar")}
              </dl>
              <WhatsappButton phone={perfil.telefono} />
              {!perfil.telefono && <p className="text-xs text-neutral-500">Todavía no dejó un teléfono: pedíselo por el chat.</p>}
            </>
          )}
        </div>
      )}
    </AnimatedModal>
  );
}
