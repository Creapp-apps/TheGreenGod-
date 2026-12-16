"use client";

import { useEffect, useState, type ReactNode } from "react";
import { AtSign, Check, FileSignature, Loader2, Mail, MessageCircle, Phone, X } from "lucide-react";
import { getPerfilContacto, type PerfilContacto } from "@/app/admin/conversation-actions";
import { AnimatedModal } from "@/components/admin/ui/animated-modal";
import { statusLabel } from "@/lib/leads/labels";
import { waMeUrl } from "@/lib/phone/wa-link";
import { cn } from "@/lib/utils";

const GENERIC = new Set(["", "contacto", "sin nombre"]);

/** Botón-ficha de acción rápida (ícono arriba, rótulo abajo), como en el perfil de WhatsApp. */
function Tile({ icon, label, href }: { icon: ReactNode; label: string; href: string }) {
  return (
    <a
      href={href}
      target={href.startsWith("http") ? "_blank" : undefined}
      rel="noopener noreferrer"
      className="flex flex-col items-center gap-1.5 rounded-2xl bg-neutral-100 px-2 py-3 text-xs font-medium text-emerald-800 transition hover:bg-emerald-50 active:scale-[.97]"
    >
      <span className="[&>svg]:size-5">{icon}</span>
      {label}
    </a>
  );
}

function Row({ icon, label, value, href }: { icon: ReactNode; label: string; value: string | null; href?: string }) {
  return (
    <div className="flex items-center gap-3 px-4 py-3">
      <span className="text-neutral-400 [&>svg]:size-4.5">{icon}</span>
      <div className="min-w-0 flex-1">
        <p className="text-xs text-neutral-500">{label}</p>
        {value ? (
          href ? (
            <a href={href} className="block break-all text-sm text-neutral-900 hover:underline">{value}</a>
          ) : (
            <p className="break-all text-sm text-neutral-900">{value}</p>
          )
        ) : (
          <p className="text-sm text-neutral-400">Sin cargar</p>
        )}
      </div>
    </div>
  );
}

/**
 * Perfil de la persona del chat (WhatsApp o Instagram), con la lógica del perfil de WhatsApp: avatar grande, nombre, a qué
 * se la puede contactar con un toque y los datos agrupados en tarjetas. Solo lectura, sin datos de salud.
 */
export function PerfilContactoDialog({ conversationId, name, avatar, onClose }: { conversationId: string; name: string; avatar?: ReactNode; onClose: () => void }) {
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

  const ig = perfil?.canal === "instagram";
  const handle = perfil?.handle?.replace(/^@/, "") || null;
  const real = perfil?.nombre && !GENERIC.has(perfil.nombre.trim().toLowerCase()) ? perfil.nombre : null;
  const title = real ?? (handle ? `@${handle}` : name);
  const subtitle = ig ? (handle && real ? `@${handle} · Instagram` : "Instagram") : perfil?.telefono ?? "WhatsApp";
  const wa = waMeUrl(perfil?.telefono);

  return (
    <AnimatedModal onClose={onClose} label={`Perfil de ${name}`}>
      {(close) => (
        <div className="min-h-full bg-neutral-50 pb-6">
          <div className="flex justify-start p-3">
            <button type="button" onClick={() => close()} aria-label="Cerrar" className="grid size-9 place-items-center rounded-full bg-neutral-200/70 hover:bg-neutral-200">
              <X className="size-4" aria-hidden />
            </button>
          </div>

          {!perfil && !error && (
            <p className="flex items-center justify-center gap-2 py-10 text-sm text-neutral-500">
              <Loader2 className="size-4 animate-spin" aria-hidden="true" /> Cargando…
            </p>
          )}
          {error && <p role="alert" className="px-5 py-6 text-sm text-red-700">No se pudo leer el perfil.</p>}

          {perfil && (
            <div className="space-y-4 px-4">
              <div className="flex flex-col items-center text-center">
                {avatar}
                <h2 className="mt-3 max-w-full truncate text-2xl font-semibold">{title}</h2>
                <p className="mt-0.5 text-sm text-neutral-500">{subtitle}</p>
              </div>

              <div className={cn("grid gap-2", [wa, perfil.telefono, perfil.email, ig && handle].filter(Boolean).length >= 3 ? "grid-cols-3" : "grid-cols-2")}>
                {wa && <Tile icon={<MessageCircle />} label="WhatsApp" href={wa} />}
                {perfil.telefono && <Tile icon={<Phone />} label="Llamar" href={`tel:${perfil.telefono}`} />}
                {perfil.email && <Tile icon={<Mail />} label="Email" href={`mailto:${perfil.email}`} />}
                {ig && handle && <Tile icon={<AtSign />} label="Instagram" href={`https://instagram.com/${handle}`} />}
              </div>
              {!perfil.telefono && (
                <p className="rounded-2xl bg-amber-50 px-4 py-3 text-center text-xs text-amber-900">
                  Todavía no dejó un teléfono: pedíselo por el chat.
                </p>
              )}

              <section className="divide-y divide-neutral-100 overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-black/[0.04]">
                <Row icon={<Phone />} label="Teléfono" value={perfil.telefono} href={perfil.telefono ? `tel:${perfil.telefono}` : undefined} />
                <Row icon={<Mail />} label="Email" value={perfil.email} href={perfil.email ? `mailto:${perfil.email}` : undefined} />
                {handle && <Row icon={<AtSign />} label="Usuario de Instagram" value={`@${handle}`} href={`https://instagram.com/${handle}`} />}
              </section>

              <section className="divide-y divide-neutral-100 overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-black/[0.04]">
                <div className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
                  <span className="text-neutral-500">Estado</span>
                  <span className="font-medium">{perfil.estado ? statusLabel(perfil.estado) : <span className="text-neutral-400">Sin cargar</span>}</span>
                </div>
                <div className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
                  <span className="flex items-center gap-2 text-neutral-500"><FileSignature className="size-4" aria-hidden /> Declaración jurada</span>
                  {perfil.djFirmada ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-semibold text-emerald-800"><Check className="size-3.5" aria-hidden /> Firmada</span>
                  ) : (
                    <span className="rounded-full bg-neutral-100 px-2.5 py-0.5 text-xs font-medium text-neutral-600">Sin firmar</span>
                  )}
                </div>
              </section>
            </div>
          )}
        </div>
      )}
    </AnimatedModal>
  );
}
