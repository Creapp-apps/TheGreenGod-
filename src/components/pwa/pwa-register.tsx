"use client";

import { useEffect } from "react";

/** Registra el service worker (solo en producción): es lo que hace instalable la app. No guarda datos del panel. */
export function PwaRegister() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {});
  }, []);
  return null;
}
