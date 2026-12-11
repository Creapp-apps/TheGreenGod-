"use client";

import { useEffect, useRef } from "react";
import { usePathname, useRouter } from "next/navigation";

const MIN_GAP_MS = 3_000;
// La bandeja es lo que más cambia: ahí además se refresca sola cada pocos segundos mientras se mira.
const LIVE_PATHS = ["/admin/leads"];
const LIVE_MS = 15_000;

/**
 * Tiempo real del panel en el celular: al volver de segundo plano (app instalada o pestaña) trae de nuevo los datos
 * del servidor. Antes solo se actualizaban el contador del menú y el hilo abierto: la lista de conversaciones quedaba
 * vieja hasta cerrar la app, porque el celular congela los timers en segundo plano y la lista solo se refrescaba si
 * el contador de «sin leer» subía.
 */
export function ResumeRefresh() {
  const router = useRouter();
  const pathname = usePathname();
  const last = useRef(0);
  const live = LIVE_PATHS.some((p) => pathname.startsWith(p));

  useEffect(() => {
    const refresh = (force = false) => {
      if (document.visibilityState !== "visible") return;
      const now = Date.now();
      if (!force && now - last.current < MIN_GAP_MS) return;
      last.current = now;
      router.refresh();
    };
    const onVisible = () => refresh();
    const onShow = () => refresh();
    const onOnline = () => refresh(true);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("pageshow", onShow);
    window.addEventListener("focus", onVisible);
    window.addEventListener("online", onOnline);
    const t = live ? setInterval(() => refresh(true), LIVE_MS) : null;
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("pageshow", onShow);
      window.removeEventListener("focus", onVisible);
      window.removeEventListener("online", onOnline);
      if (t) clearInterval(t);
    };
  }, [router, live]);

  return null;
}
