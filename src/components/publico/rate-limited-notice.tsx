"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { mmss } from "@/lib/publico/wait";

/** Pantalla de espera por límite de ráfagas: cuenta regresiva en vivo y recarga sola al llegar a cero. */
export function RateLimitedNotice({ seconds }: { seconds: number }) {
  const router = useRouter();
  // El instante límite se fija al montar; useState con inicializador lazy evita llamar a Date.now() en cada render.
  const [until] = useState(() => Date.now() + seconds * 1000);
  const [left, setLeft] = useState(seconds);
  useEffect(() => {
    const tick = () => {
      const l = Math.max(0, Math.ceil((until - Date.now()) / 1000));
      setLeft(l);
      if (l === 0) router.refresh();
    };
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [until, router]);

  return (
    <div role="status" className="rounded-2xl border border-pub-line-dark bg-pub-night-2/40 p-6 sm:p-8">
      <h1 className="font-pub-serif text-2xl font-semibold text-pub-on-night">Un momento, por favor</h1>
      <p className="mt-4 text-pub-on-night-dim">
        Recibimos muchas solicitudes seguidas desde tu conexión. Tu enlace sigue siendo válido: no lo cierres, se actualiza solo.
      </p>
      <p className="mt-6 font-pub-serif text-4xl font-semibold tabular-nums text-pub-on-night" aria-live="off">
        {mmss(left)}
      </p>
    </div>
  );
}
