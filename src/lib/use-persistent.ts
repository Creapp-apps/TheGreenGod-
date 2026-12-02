"use client";

import { useCallback, useSyncExternalStore } from "react";

// Preferencia guardada en este navegador (localStorage), sin parpadeo de hidratación:
// el servidor renderiza `fallback` y el cliente adopta lo guardado apenas hidrata.
const listeners = new Set<() => void>();

function subscribe(cb: () => void) {
  listeners.add(cb);
  window.addEventListener("storage", cb);
  return () => {
    listeners.delete(cb);
    window.removeEventListener("storage", cb);
  };
}

export function usePersistentString(key: string, fallback: string): [string, (v: string) => void] {
  const value = useSyncExternalStore(
    subscribe,
    () => {
      try {
        return localStorage.getItem(key) ?? fallback;
      } catch {
        return fallback;
      }
    },
    () => fallback,
  );
  const set = useCallback(
    (v: string) => {
      try {
        localStorage.setItem(key, v);
      } catch {
        // Sin almacenamiento (modo privado): el cambio vale solo hasta recargar.
      }
      listeners.forEach((l) => l());
    },
    [key],
  );
  return [value, set];
}
