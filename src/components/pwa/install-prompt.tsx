"use client";

import { useEffect, useState } from "react";
import { Download, Share, SquarePlus, X } from "lucide-react";

type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };

const DISMISS_KEY = "pwa-install-dismissed";
const DISMISS_DAYS = 14;

/**
 * Invitación a instalar la app en el celular. Android/Chrome: botón «Instalar» (evento beforeinstallprompt).
 * iPhone/iPad (Safari no tiene ese evento): instrucciones de «Compartir → Agregar a inicio».
 * Solo en pantallas chicas, nunca si ya está instalada, y si se descarta no vuelve a aparecer por 14 días.
 */
export function InstallPrompt() {
  const [event, setEvent] = useState<InstallEvent | null>(null);
  const [ios, setIos] = useState(false);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const standalone = window.matchMedia("(display-mode: standalone)").matches || (navigator as unknown as { standalone?: boolean }).standalone === true;
    const small = window.matchMedia("(max-width: 767px)").matches;
    const dismissedAt = Number(localStorage.getItem(DISMISS_KEY) ?? 0);
    const recentlyDismissed = Date.now() - dismissedAt < DISMISS_DAYS * 86_400_000;
    if (standalone || !small || recentlyDismissed) return;

    const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent) && !/crios|fxios/i.test(navigator.userAgent);
    // (en un timeout: no se cambia el estado de forma síncrona dentro del efecto)
    const t = isIos
      ? setTimeout(() => {
          setIos(true);
          setVisible(true);
        }, 0)
      : null;
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setEvent(e as InstallEvent);
      setVisible(true);
    };
    const onInstalled = () => setVisible(false);
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      if (t) clearTimeout(t);
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  function dismiss() {
    localStorage.setItem(DISMISS_KEY, String(Date.now()));
    setVisible(false);
  }

  async function install() {
    if (!event) return;
    await event.prompt();
    await event.userChoice.catch(() => null);
    setEvent(null);
    setVisible(false);
  }

  if (!visible || (!event && !ios)) return null;

  return (
    <div
      role="dialog"
      aria-label="Instalar la app"
      className="fixed inset-x-3 bottom-3 z-50 rounded-2xl border border-neutral-200 bg-white p-4 shadow-lg md:hidden"
      style={{ paddingBottom: "max(1rem, env(safe-area-inset-bottom))" }}
    >
      <button type="button" onClick={dismiss} aria-label="Cerrar" className="absolute right-2 top-2 rounded-full p-1 text-neutral-500 hover:bg-neutral-100">
        <X className="size-4" />
      </button>
      <p className="pr-6 text-sm font-semibold">Instalá la app en tu celular</p>
      {ios ? (
        <p className="mt-1 flex flex-wrap items-center gap-x-1 text-sm text-neutral-600">
          Tocá <Share className="inline size-4" aria-label="Compartir" /> y después <SquarePlus className="inline size-4" aria-hidden /> «Agregar a inicio».
        </p>
      ) : (
        <>
          <p className="mt-1 text-sm text-neutral-600">Entrá más rápido, en pantalla completa y como una app más.</p>
          <button type="button" onClick={install} className="mt-3 inline-flex items-center gap-2 rounded-full bg-neutral-900 px-4 py-2 text-sm font-medium text-white">
            <Download className="size-4" aria-hidden /> Instalar
          </button>
        </>
      )}
    </div>
  );
}
