"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";

export const ZOOMS = [80, 100, 120, 150, 200];

type Controls = {
  zoom: number;
  stepZoom: (dir: -1 | 1) => void;
  showInactive: boolean;
  setShowInactive: (v: boolean) => void;
  fullscreen: boolean;
  canFullscreen: boolean;
  toggleFullscreen: () => Promise<void>;
};

const Ctx = createContext<Controls | null>(null);

export function useAgendaControls(): Controls {
  const c = useContext(Ctx);
  if (!c) throw new Error("useAgendaControls fuera de AgendaControlsProvider");
  return c;
}

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const nextFullscreenChange = () =>
  new Promise<void>((resolve) => {
    const done = () => {
      document.removeEventListener("fullscreenchange", done);
      resolve();
    };
    document.addEventListener("fullscreenchange", done);
    setTimeout(done, 700); // por si el navegador no emite el evento
  });

/**
 * Estado de la agenda que NO debe reiniciarse al cambiar de período: zoom, "mostrar cancelados" y pantalla completa.
 * Vive por encima de la zona que se recarga al navegar.
 */
export function AgendaControlsProvider({ children }: { children: React.ReactNode }) {
  const [zoom, setZoom] = useState(100);
  const [showInactive, setShowInactive] = useState(true);
  const [fullscreen, setFullscreen] = useState(false);
  const [canFullscreen, setCanFullscreen] = useState(false);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- detección de soporte tras montar
    setCanFullscreen(!!document.fullscreenEnabled);
    const onChange = () => setFullscreen(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  const stepZoom = useCallback(
    (dir: -1 | 1) => setZoom((z) => ZOOMS[Math.min(ZOOMS.length - 1, Math.max(0, ZOOMS.indexOf(z) + dir))]),
    [],
  );

  // Entrar/salir de pantalla completa cambia el tamaño de la ventana de golpe y la página parpadea.
  // Con View Transitions el navegador mezcla suavemente la imagen anterior con la nueva; sin soporte,
  // se baja y se sube la opacidad alrededor del cambio.
  const toggleFullscreen = useCallback(async () => {
    const root = document.getElementById("agenda-root");
    if (!root) return;
    const flip = async () => {
      try {
        if (document.fullscreenElement) await document.exitFullscreen();
        else await root.requestFullscreen();
        await nextFullscreenChange();
        await wait(40); // deja que el layout se asiente antes de la imagen final
      } catch {
        /* el navegador lo bloqueó: no pasa nada */
      }
    };
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const vt = (document as Document & { startViewTransition?: (cb: () => Promise<void>) => { finished: Promise<void> } }).startViewTransition;
    if (vt && !reduce) {
      document.documentElement.classList.add("agenda-vt");
      const t = vt.call(document, flip);
      try {
        await t.finished;
      } finally {
        document.documentElement.classList.remove("agenda-vt");
      }
      return;
    }
    root.style.transition = reduce ? "none" : "opacity 160ms ease";
    root.style.opacity = "0";
    await wait(reduce ? 0 : 170);
    await flip();
    root.style.opacity = "1";
    await wait(180);
    root.style.transition = "";
    root.style.opacity = "";
  }, []);

  const value = useMemo(
    () => ({ zoom, stepZoom, showInactive, setShowInactive, fullscreen, canFullscreen, toggleFullscreen }),
    [zoom, stepZoom, showInactive, fullscreen, canFullscreen, toggleFullscreen],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
