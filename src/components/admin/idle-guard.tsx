"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { idleState, shouldSendHeartbeat } from "@/lib/mcp/idle-timer";

const LOGOUT_URL = "/api/panel/cerrar-sesion?motivo=inactividad";
const SHARED_KEY = "panel:ultima-actividad";
const EVENTS = ["pointerdown", "keydown", "scroll", "touchstart"] as const;

/**
 * Temporizador de inactividad del panel. Avisa 60 s antes de cerrar y cierra la sesión al vencer (lo que corta también
 * las conexiones MCP). Es una comodidad: el vencimiento real lo decide el servidor en cada pedido y en cada latido.
 */
export function IdleGuard({ limitMin, warnSeconds = 60, disabled = false }: { limitMin: number; warnSeconds?: number; /** Celular: sin temporizador ni cierre por inactividad. */ disabled?: boolean }) {
  const lastActivity = useRef(0);
  const lastBeat = useRef(0);
  const warning = useRef(false);
  const [remaining, setRemaining] = useState<number | null>(null);

  // Navegación completa (no de Next): la ruta cierra la sesión y borra las cookies.
  const goLogout = useCallback(() => {
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.href = LOGOUT_URL;
  }, []);

  const beat = useCallback(async () => {
    lastBeat.current = Date.now();
    try {
      const r = await fetch("/api/panel/actividad", { method: "POST", credentials: "same-origin" });
      if (r.status === 401) goLogout();
    } catch {
      // Sin red no se puede avisar: el servidor decide cuando vuelva.
    }
  }, [goLogout]);

  const stay = useCallback(() => {
    lastActivity.current = Date.now();
    warning.current = false;
    setRemaining(null);
    void beat();
  }, [beat]);

  useEffect(() => {
    if (disabled) return;
    lastActivity.current = Date.now();
    lastBeat.current = Date.now();
    const onActivity = () => {
      if (warning.current) return; // con el aviso abierto solo cuenta «Seguir conectado»
      const now = Date.now();
      lastActivity.current = now;
      try {
        localStorage.setItem(SHARED_KEY, String(now)); // otras pestañas del panel ven esta actividad
      } catch {
        // sin almacenamiento: cada pestaña cuenta la suya
      }
      if (shouldSendHeartbeat(lastBeat.current, now)) void beat();
    };
    for (const e of EVENTS) window.addEventListener(e, onActivity, { passive: true });
    const timer = window.setInterval(() => {
      let shared = 0;
      try {
        shared = Number(localStorage.getItem(SHARED_KEY)) || 0;
      } catch {
        // ver arriba
      }
      if (shared > lastActivity.current && !warning.current) lastActivity.current = shared;
      const s = idleState({ lastActivityMs: lastActivity.current, nowMs: Date.now(), limitMin, warnSec: warnSeconds });
      if (s.phase === "expired") goLogout();
      else if (s.phase === "warning") {
        warning.current = true;
        setRemaining(s.remainingSec);
      }
    }, 1000);
    return () => {
      for (const e of EVENTS) window.removeEventListener(e, onActivity);
      window.clearInterval(timer);
    };
  }, [limitMin, warnSeconds, beat, goLogout, disabled]);

  if (remaining === null) return null;
  return (
    <div role="alertdialog" aria-modal="true" aria-labelledby="idle-title" className="fixed inset-0 z-[100] grid place-items-center bg-black/50 p-4">
      <div className="w-full max-w-sm rounded-2xl bg-white p-6 text-neutral-900 shadow-xl">
        <h2 id="idle-title" className="text-base font-semibold">
          ¿Seguís ahí?
        </h2>
        <p className="mt-2 text-sm text-neutral-600">
          Por seguridad vamos a cerrar tu sesión en <strong>{remaining} s</strong>. También se cortan las conexiones con asistentes (MCP).
        </p>
        <button type="button" onClick={stay} className="mt-4 w-full rounded-lg bg-neutral-900 px-4 py-2 text-sm font-medium text-white">
          Seguir conectado
        </button>
      </div>
    </div>
  );
}
