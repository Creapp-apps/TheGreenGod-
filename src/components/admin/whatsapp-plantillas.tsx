"use client";

// «Escribirle por WhatsApp» con plantillas: el botón abre un modal central con los mensajes institucionales ya armados de la ONG. Al elegir
// uno se abre WhatsApp con ese texto cargado (con el primer nombre de la persona), listo para enviar. No pasa por la API de Meta.

import { useEffect, useId, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "motion/react";
import { Loader2, MessageCircle, MessageSquareText, X } from "lucide-react";
import { getPlantillasWhatsapp } from "@/app/admin/plantillas-wa/actions";
import { waMeUrl } from "@/lib/phone/wa-link";
import { renderPlantilla, type Plantilla } from "@/lib/whatsapp/plantillas";
import { cn } from "@/lib/utils";

type Props = {
  phone: string | null | undefined;
  /** Nombre de la persona: reemplaza [NOMBRE] en las plantillas. */
  nombre?: string | null;
  /** Mensaje ya sugerido por la pantalla (por ejemplo el del legajo): va primero, antes de las plantillas de la ONG. */
  sugerido?: { titulo: string; texto: string };
  label?: string;
  className?: string;
};

export function WhatsappPlantillasButton({ phone, nombre, sugerido, label = "Escribirle por WhatsApp", className }: Props) {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<Plantilla[] | null>(null);
  const [failed, setFailed] = useState(false);
  const titleId = useId();

  useEffect(() => {
    if (!open || items) return;
    let alive = true;
    getPlantillasWhatsapp().then((p) => alive && setItems(p)).catch(() => alive && setFailed(true));
    return () => { alive = false; };
  }, [open, items]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [open]);

  if (!waMeUrl(phone)) return null;

  const send = (texto?: string) => {
    const href = waMeUrl(phone, texto);
    if (href) window.open(href, "_blank", "noopener,noreferrer");
    setOpen(false);
  };
  const lista: { id: string; titulo: string; texto: string }[] = [
    ...(sugerido ? [{ id: "sugerido", ...sugerido }] : []),
    ...(items ?? []).map((p) => ({ id: p.id, titulo: p.titulo, texto: p.texto })),
  ];

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        className={cn("relative z-10 inline-flex items-center gap-1.5 rounded-md border border-green-600/30 bg-green-50 px-2 py-1 text-xs font-medium text-green-800 hover:bg-green-100", className)}
      >
        <MessageCircle className="size-3.5" aria-hidden="true" />
        {label}
      </button>
      {typeof document !== "undefined" &&
        createPortal(
          <AnimatePresence>
            {open && (
              <motion.div className="fixed inset-0 z-[100] grid place-items-center p-4" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}>
                <button type="button" aria-label="Cerrar" tabIndex={-1} onClick={() => setOpen(false)} className="absolute inset-0 cursor-default bg-black/45 backdrop-blur-[2px]" />
                <motion.div
                  role="dialog"
                  aria-modal="true"
                  aria-labelledby={titleId}
                  className="relative flex max-h-[85vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
                  initial={{ opacity: 0, y: 16, scale: 0.96 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 8, scale: 0.98 }}
                  transition={{ type: "spring", stiffness: 380, damping: 30 }}
                >
                  <header className="flex items-start justify-between gap-3 border-b border-neutral-100 px-5 py-4">
                    <div>
                      <h2 id={titleId} className="text-base font-semibold text-neutral-900">Escribirle por WhatsApp</h2>
                      <p className="text-xs text-neutral-500">Elegí un mensaje: se abre WhatsApp con el texto listo para enviar.</p>
                    </div>
                    <button type="button" onClick={() => setOpen(false)} aria-label="Cerrar" className="rounded-md p-1 text-neutral-500 hover:bg-neutral-100 hover:text-neutral-900">
                      <X className="size-5" aria-hidden="true" />
                    </button>
                  </header>
                  <div className="space-y-2 overflow-y-auto p-4">
                    {!items && !failed && (
                      <p className="flex items-center gap-2 px-1 py-4 text-sm text-neutral-500"><Loader2 className="size-4 animate-spin" aria-hidden="true" />Cargando plantillas…</p>
                    )}
                    {failed && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">No pudimos cargar las plantillas. Podés escribir sin plantilla.</p>}
                    {items && lista.length === 0 && <p className="px-1 py-2 text-sm text-neutral-500">Todavía no hay plantillas cargadas.</p>}
                    {lista.map((p) => (
                      <button key={p.id} type="button" onClick={() => send(renderPlantilla(p.texto, nombre))} className="group block w-full rounded-xl border border-neutral-200 p-3 text-left transition hover:border-green-600/50 hover:bg-green-50/60">
                        <span className="flex items-center gap-2 text-sm font-semibold text-neutral-900"><MessageSquareText className="size-4 text-green-700" aria-hidden="true" />{p.titulo}</span>
                        <span className="mt-1 line-clamp-3 block whitespace-pre-line text-xs text-neutral-600">{renderPlantilla(p.texto, nombre)}</span>
                      </button>
                    ))}
                  </div>
                  <footer className="border-t border-neutral-100 px-4 py-3">
                    <button type="button" onClick={() => send()} className="text-sm text-neutral-600 underline-offset-4 hover:text-neutral-900 hover:underline">Escribir sin plantilla</button>
                  </footer>
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body,
        )}
    </>
  );
}
