"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/** Mantiene la pantalla al día casi en tiempo real: vuelve a traer los datos del servidor cada pocos segundos mientras se mira. */
export function LiveRefresh({ everyMs = 15_000 }: { everyMs?: number }) {
  const router = useRouter();
  useEffect(() => {
    const t = setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, everyMs);
    return () => clearInterval(t);
  }, [router, everyMs]);
  return null;
}
