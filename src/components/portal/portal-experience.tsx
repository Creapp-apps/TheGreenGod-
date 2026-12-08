"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { detectTierInput } from "@/lib/portal/detect";
import { pickTier, type Tier } from "@/lib/portal/tier";
import { claimNext, remaining, simulateOther, type SlotState } from "@/lib/portal/slots";
import type { BrandIdentity } from "@/lib/brand/identity";
import type { PortalMode } from "@/lib/portal/gate";
import { claimPortalAccess, pollPortal } from "@/app/portal/actions";
import { LoadingStatus } from "./loading-status";
import { PortalIntro } from "./portal-intro";
import { PortalForm } from "./portal-form";
import { PortalSceneFallback } from "./portal-scene-fallback";

// Escena A (three.js): solo se descarga en /portal y nunca en el servidor.
const PortalScene3D = dynamic(() => import("./portal-scene-3d").then((m) => m.PortalScene3D), { ssr: false });

type Phase = "idle" | "claiming" | "crossing" | "done";

const ENTERING = ["Abriendo el sitio…", "Cruzando la puerta…", "Ya casi estamos…"] as const;

export function PortalExperience({
  brand,
  capacity = 30,
  initialTaken = 12,
  live,
  forceTier,
}: {
  brand: BrandIdentity;
  capacity?: number;
  initialTaken?: number;
  /** Estado real de la ONG. Sin esto, vista previa: cupos simulados y sin tocar la base. */
  live?: { mode: PortalMode; capacity: number; taken: number[] };
  /** Solo revisión: fuerza la escena A o B (?escena=a|b). */
  forceTier?: Tier;
}) {
  const router = useRouter();
  const [slots, setSlots] = useState<SlotState>(() =>
    live
      ? { capacity: live.capacity, taken: live.taken }
      : { capacity, taken: Array.from({ length: Math.min(initialTaken, capacity) }, (_, i) => i + 1) },
  );
  const [mode, setMode] = useState<PortalMode>(live?.mode ?? "open");
  const [serverError, setServerError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [phase, setPhase] = useState<Phase>("idle");
  const [claimedSeq, setClaimedSeq] = useState<number | null>(null);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [tier, setTier] = useState<Tier | null>(null);
  const [revealed, setRevealed] = useState(false);
  const [mountScene, setMountScene] = useState(false);
  const [sceneReady, setSceneReady] = useState(false);
  const settle = useCallback(() => setMountScene(true), []);
  const onSceneReady = useCallback(() => setSceneReady(true), []);
  const reveal = useCallback(() => setRevealed(true), []);
  const phaseRef = useRef<Phase>("idle");
  const claimTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const left = remaining(slots);

  useEffect(() => {
    // Detección solo posible en el navegador, después de hidratar (evita que el servidor y el cliente difieran).
    const input = detectTierInput();
    /* eslint-disable react-hooks/set-state-in-effect -- el estado depende de APIs del navegador */
    setReducedMotion(input.reducedMotion);
    setTier(forceTier ?? pickTier(input));
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [forceTier]);

  const fallToB = useCallback(() => setTier("b"), []);

  // Estado real: cada 6 s se consulta el servidor para apagar los orbes en vivo y enterarse de pausas o bloqueos.
  useEffect(() => {
    if (!live) return;
    const id = setInterval(async () => {
      if (document.hidden || phaseRef.current !== "idle") return;
      const s = await pollPortal();
      if (!s) return;
      if (s.mode === "off") return router.replace("/");
      setMode(s.mode);
      setSlots((cur) => (cur.capacity === s.capacity && cur.taken.length === s.taken.length && cur.taken.every((n, i) => n === s.taken[i]) ? cur : { capacity: s.capacity, taken: s.taken }));
    }, 6000);
    return () => clearInterval(id);
  }, [live, router]);

  // Vista previa: otros visitantes gastan ingresos (simulado). Se frena con 2 libres para que el prototipo siga probable.
  useEffect(() => {
    if (live) return;
    let t: ReturnType<typeof setTimeout>;
    const tick = () => {
      setSlots((s) => (remaining(s) > 2 ? simulateOther(s, Math.random) : s));
      t = setTimeout(tick, 4000 + Math.random() * 5000);
    };
    t = setTimeout(tick, 4000 + Math.random() * 5000);
    return () => clearTimeout(t);
  }, [live]);

  useEffect(() => () => {
    if (claimTimer.current) clearTimeout(claimTimer.current);
  }, []);

  const go = useCallback((p: Phase) => {
    phaseRef.current = p;
    setPhase(p);
  }, []);

  const handleSubmit = useCallback(
    async (first: string, last: string, linkCode: string, meta: { human: boolean; trap: string; elapsedMs: number }) => {
      if (phaseRef.current !== "idle" || submitting) return;
      setServerError(null);
      let seq: number | null = null;
      if (live) {
        setSubmitting(true);
        try {
          const r = await claimPortalAccess({ first, last, linkCode, ...meta });
          if (!r.ok) {
            setServerError(
              r.message ??
                { invalido: "Revisá tu nombre y apellido.", codigo: "Revisá tu código de vinculación.", codigo_usado: "Ese código de vinculación ya se usó para ingresar.", humano: "No pudimos confirmar que sos una persona. Probá de nuevo.", cerrado: "El acceso está cerrado por el momento.", pausado: "Los ingresos están en pausa por ahora.", completo: "Se agotaron los ingresos.", limite: "Ya se usaron varios ingresos desde esta conexión. Probá más tarde.", error: "No pudimos registrar tu ingreso. Probá de nuevo." }[r.error],
            );
            if (r.error === "completo" || r.error === "pausado" || r.error === "cerrado") void pollPortal().then((s) => s && (setMode(s.mode), setSlots({ capacity: s.capacity, taken: s.taken })));
            return;
          }
          seq = r.seq;
          setSlots((cur) => (cur.taken.includes(r.seq) ? cur : { ...cur, taken: [...cur.taken, r.seq].sort((x, y) => x - y) }));
        } catch {
          setServerError("No pudimos registrar tu ingreso. Probá de nuevo.");
          return;
        } finally {
          setSubmitting(false);
        }
      } else {
        const r = claimNext(slots);
        if (r.seq === null) return;
        setSlots(r.state);
        seq = r.seq;
      }
      setClaimedSeq(seq);
      go("claiming");
      claimTimer.current = setTimeout(() => go("crossing"), reducedMotion ? 200 : 1100);
    },
    [slots, go, reducedMotion, live, submitting],
  );

  const handleCrossed = useCallback(() => {
    if (phaseRef.current !== "crossing") return;
    go("done");
  }, [go]);

  useEffect(() => {
    if (phase !== "done") return;
    const t = setTimeout(() => router.push("/asociarme"), 700);
    return () => clearTimeout(t);
  }, [phase, router]);

  const busy = phase !== "idle" || submitting;

  return (
    <div className="relative min-h-dvh overflow-hidden bg-pub-night">
      {tier === "a" && mountScene && (
        <PortalScene3D
          capacity={slots.capacity}
          taken={slots.taken}
          claimedSeq={claimedSeq}
          crossing={phase === "crossing" || phase === "done"}
          reducedMotion={reducedMotion}
          revealed={revealed}
          onCrossed={handleCrossed}
          onFail={fallToB}
          skipFpsGuard={forceTier === "a"}
          onReady={onSceneReady}
        />
      )}
      {tier === "b" && (
        <PortalSceneFallback
          capacity={slots.capacity}
          taken={slots.taken}
          claimedSeq={claimedSeq}
          crossing={phase === "crossing" || phase === "done"}
          reducedMotion={reducedMotion}
          onCrossed={handleCrossed}
        />
      )}

      <div
        className={`relative z-10 flex min-h-dvh flex-col items-center justify-end px-4 pb-[max(1rem,env(safe-area-inset-bottom))] transition-opacity duration-700 sm:pb-[9vh] ${
          phase === "crossing" || phase === "done" ? "pointer-events-none opacity-0" : "opacity-100"
        }`}
      >
        {/* Contador proyectado en el cielo nocturno */}
        <div
          className="pointer-events-none absolute inset-x-0 top-[6vh] text-center transition-all duration-[1400ms] ease-out sm:top-[3.5vh]"
          style={{ opacity: revealed ? 1 : 0, transform: revealed ? "none" : "translateY(-18px)", transitionDelay: revealed ? "900ms" : "0ms" }}
        >
          <p
            aria-live="polite"
            className="mt-2 font-[family-name:var(--font-oswald)] text-5xl uppercase leading-none tracking-wide sm:text-7xl [text-shadow:0_0_28px_rgba(184,242,74,0.45),0_0_70px_rgba(184,242,74,0.2)]"
          >
            <span className="text-pub-lime">{left}</span>
            <span className="text-pub-on-night-dim"> / {slots.capacity}</span>
          </p>
          <p className="mt-3 text-sm text-pub-on-night-dim [text-shadow:0_0_12px_rgba(0,0,0,0.8)]">
            {mode === "locked"
              ? "Acceso cerrado por el momento"
              : mode === "paused"
                ? "Ingresos en pausa"
                : left > 0
                  ? left === 1
                    ? "Queda 1 ingreso disponible"
                    : `Quedan ${left} ingresos disponibles`
                  : "No quedan ingresos"}
          </p>
        </div>
        <div
          className="flex w-full justify-center transition-all duration-[1400ms] ease-out"
          style={{ opacity: revealed ? 1 : 0, transform: revealed ? "none" : "translateY(36px)", transitionDelay: revealed ? "1500ms" : "0ms" }}
        >
          <PortalForm capacity={slots.capacity} remaining={left} busy={busy} blocked={mode === "paused" || mode === "locked" ? mode : null} serverError={serverError} onSubmit={handleSubmit} />
        </div>
      </div>
      <PortalIntro brand={brand} reducedMotion={reducedMotion} ready={tier === "b" || sceneReady} onSettled={settle} onReveal={reveal} />

      <div
        aria-hidden
        className={`pointer-events-none absolute inset-0 z-20 flex items-end justify-center bg-pub-night pb-[18vh] transition-opacity duration-700 ${phase === "done" ? "opacity-100" : "opacity-0"}`}
      >
        {phase === "done" && <LoadingStatus steps={ENTERING} />}
      </div>
    </div>
  );
}
