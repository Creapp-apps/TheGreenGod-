"use client";

// Primera vez en el portal, sin membresía: bienvenida con animación, las tarjetas de cada plan que entran con rebote, y al elegir una las
// demás se van de la pantalla en desorden y queda la elegida flotando en el centro, con sus beneficios y «Confirmar Membresía».

import { useEffect, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Check, Loader2 } from "lucide-react";
import { useBrandIdentity } from "@/components/brand/brand-identity";
import { CollectibleCard } from "@/components/ui/collectible-card";
import { MembershipCard } from "@/components/ui/membership-card";
import { elegirMembresia, planesPaciente, type PatientPlan } from "@/app/paciente/pedido-actions";
import { formatMoney } from "@/lib/paciente/orders";
import { BrandHead } from "./brand-head";
import type { PatientView } from "./patient-app";

const EASE = [0.22, 1, 0.36, 1] as const;
const BOUNCE = { type: "spring", stiffness: 140, damping: 9, mass: 1 } as const;

const ERRORES: Record<string, string> = {
  plan_no_disponible: "Esa membresía ya no está disponible. Elegí otra.",
  sesion: "Tu sesión venció. Volvé a ingresar.",
  error: "No pudimos guardar tu elección. Probá de nuevo.",
};

/** Hacia dónde sale cada tarjeta cuando se elige otra: lejos, girando, cada una para un lado distinto (siempre el mismo por índice). */
function salida(i: number) {
  const ang = ((i * 137) % 360) * (Math.PI / 180);
  return { x: Math.cos(ang) * 900, y: Math.sin(ang) * 700 - 200, rotate: (i % 2 ? 1 : -1) * (50 + i * 23), scale: 0.5, opacity: 0 };
}

/** De dónde llega cada tarjeta al entrar: desde arriba, desordenadas, y rebotan hasta acomodarse. */
function entrada(i: number) {
  return { y: -700 - i * 90, x: (i % 2 ? 1 : -1) * (60 + i * 25), rotate: (i % 2 ? 1 : -1) * (18 + i * 6), opacity: 0 };
}

function PlanCard({ plan, me, big }: { plan: PatientPlan; me: PatientView; big?: boolean }) {
  const name = `${me.firstName} ${me.lastName}`.trim();
  const n = me.legajo ?? "—";
  // El tamaño sale de la altura disponible (--h): la tarjeta se achica para que todo entre sin scrollear. `touch-auto`: se puede
  // arrastrar hacia el costado también sobre la tarjeta (por defecto solo deja el gesto vertical).
  return plan.arte ? (
    <CollectibleCard name={name} number={n} tier={plan.nombre} arte={plan.arte} sellos={0} intro={!!big} className="w-[calc(var(--h)*2/3)] touch-auto" />
  ) : (
    <MembershipCard name={name} number={n} tier={plan.nombre} tone={plan.tono} className="w-[calc(var(--h)*0.95)] touch-auto" />
  );
}

/**
 * `primera`: bienvenida del primer ingreso, sin membresía. `cambio`: el socio ya tiene una y la quiere cambiar desde Ajustes (sin bienvenida;
 * la actual va marcada, y `onCancel` lo deja volver sin cambiar nada).
 * Ocupa exactamente la pantalla (100dvh): el encabezado, las tarjetas y el botón se reparten el alto, sin scroll de página.
 */
export function MembershipOnboarding({ me, onDone, modo = "primera", onCancel }: { me: PatientView; onDone: () => void; modo?: "primera" | "cambio"; onCancel?: () => void }) {
  const cambio = modo === "cambio";
  const reduced = useReducedMotion() ?? false;
  const brand = useBrandIdentity();
  const [plans, setPlans] = useState<PatientPlan[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [showCards, setShowCards] = useState(false);
  const [sel, setSel] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    planesPaciente().then((p) => alive && setPlans(p)).catch(() => alive && setFailed(true));
    return () => { alive = false; };
  }, []);
  // Las tarjetas entran después de que se lee la bienvenida.
  useEffect(() => {
    const t = setTimeout(() => setShowCards(true), reduced || cambio ? 300 : 3600);
    return () => clearTimeout(t);
  }, [reduced, cambio]);

  const chosen = plans?.find((p) => p.slug === sel) ?? null;
  const visible = plans ? (chosen ? [chosen] : plans) : [];

  async function confirm() {
    if (!chosen) return;
    if (cambio && chosen.slug === me.membershipSlug) {
      onCancel?.();
      return;
    }
    setBusy(true);
    setError(null);
    const r = await elegirMembresia(chosen.slug);
    if (r.ok) onDone();
    else {
      setError(ERRORES[r.error] ?? ERRORES.error);
      setBusy(false);
    }
  }

  const words = (cambio ? "Cambiá tu membresía" : `Bienvenida por primera vez a tu portal de ${brand.name}`).split(" ");

  return (
    <div className="mx-auto flex h-[calc(100dvh-3rem)] w-full max-w-xl flex-col items-center gap-2 text-center sm:h-[calc(100dvh-5rem)]">
      <AnimatePresence initial={false}>
        {!chosen && (
          <motion.div key="encabezado" className="flex shrink-0 flex-col items-center gap-2" exit={{ opacity: 0, height: 0, marginBottom: -8 }} transition={{ duration: 0.35 }}>
            <motion.div initial={reduced ? false : { opacity: 0, scale: 0.6, rotate: -8 }} animate={{ opacity: 1, scale: 1, rotate: 0 }} transition={{ ...BOUNCE, delay: 0.1 }}>
              <BrandHead size={64} />
            </motion.div>
            <h1 className="max-w-md font-pub-serif text-2xl font-semibold leading-tight tracking-tight sm:text-3xl" aria-label={words.join(" ")}>
              {words.map((w, i) => (
                <motion.span
                  key={i}
                  aria-hidden="true"
                  className="inline-block pr-[0.26em]"
                  initial={reduced ? false : { opacity: 0, y: 40, scale: 0.7, filter: "blur(10px)" }}
                  animate={{ opacity: 1, y: 0, scale: 1, filter: "blur(0px)" }}
                  transition={{ type: "spring", stiffness: 170, damping: 12, delay: 0.5 + i * 0.12 }}
                >
                  {w}
                </motion.span>
              ))}
            </h1>
            {!cambio && (
              <motion.p initial={reduced ? false : { opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.7, ease: EASE, delay: reduced ? 0 : 1.9 }} className="max-w-md text-sm leading-snug text-pub-on-night-dim">
                En este portal, vas a poder consultar todos tus datos, tus pedidos, y poder realizar las solicitudes de dispensas correspondientes a tu cupo mensual.
              </motion.p>
            )}
            <motion.p initial={reduced ? false : { opacity: 0, scale: 0.8 }} animate={{ opacity: 1, scale: 1 }} transition={{ ...BOUNCE, delay: reduced || cambio ? 0.8 : 2.9 }} className="font-pub-serif text-lg font-semibold text-pub-lime">
              {cambio ? "Elegí la membresía que querés tener" : "Por favor, elegí una membresía"}
            </motion.p>
          </motion.div>
        )}
      </AnimatePresence>

      {failed && <p role="alert" className="rounded-2xl bg-red-400/10 px-4 py-3 text-red-300">No pudimos cargar las membresías. Volvé a ingresar.</p>}

      {/* Las tarjetas ocupan el alto que sobra (`--h` = alto de la tarjeta, menos lo que ocupa su rótulo). Si no entran todas a lo ancho, se desliza de costado. */}
      <div className="min-h-0 w-full flex-1 [container-type:size]" style={{ "--h": "min(calc(100cqh - 84px), 99cqw, 420px)" } as React.CSSProperties}>
        {showCards && plans && (
          <div className={`flex h-full w-full items-start gap-4 ${chosen ? "justify-center overflow-visible" : "snap-x snap-mandatory overflow-x-auto overflow-y-hidden px-[calc((100cqw-var(--h)*2/3)/2)] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"}`}>
            <AnimatePresence mode="popLayout">
              {visible.map((p) => {
                const i = plans.indexOf(p);
                const isSel = chosen?.slug === p.slug;
                return (
                  <motion.div
                    key={p.slug}
                    layout={!reduced}
                    className="flex shrink-0 snap-center flex-col items-center gap-2"
                    initial={reduced ? { opacity: 0 } : entrada(i)}
                    animate={reduced ? { opacity: 1 } : { x: 0, y: 0, rotate: 0, opacity: 1, scale: isSel ? 1.03 : 1 }}
                    exit={reduced ? { opacity: 0 } : { ...salida(i), transition: { duration: 0.7, ease: [0.5, 0, 0.9, 0.4] } }}
                    transition={{ ...BOUNCE, delay: chosen ? 0 : i * 0.14, opacity: { duration: 0.3, delay: chosen ? 0 : i * 0.14 } }}
                  >
                    <motion.button
                      type="button"
                      disabled={isSel}
                      onClick={() => { setSel(p.slug); setError(null); }}
                      aria-label={`Elegir la membresía ${p.nombre}: ${p.gramos} gramos por mes, ${formatMoney(p.cuota ?? 0)}`}
                      className="rounded-[7%/4.7%] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-pub-lime"
                      whileHover={reduced || isSel ? undefined : { y: -8, scale: 1.03 }}
                      whileTap={reduced || isSel ? undefined : { scale: 0.97 }}
                      // Ya elegida: flota suave en el centro.
                      {...(isSel && !reduced ? { animate: { y: [0, -8, 0] }, transition: { duration: 3.2, repeat: Infinity, ease: "easeInOut" as const } } : { transition: { type: "spring" as const, stiffness: 300, damping: 14 } })}
                    >
                      <PlanCard plan={p} me={me} big={isSel} />
                    </motion.button>
                    <p className="text-center leading-tight">
                      <span className="block font-pub-serif text-base font-semibold">{p.nombre}</span>
                      {cambio && p.slug === me.membershipSlug && <span className="mx-auto my-0.5 inline-block rounded-full bg-pub-lime/20 px-2 py-0.5 text-[11px] font-semibold text-pub-lime">Tu membresía actual</span>}
                      <span className="block text-xs text-pub-on-night-dim">{p.gramos} g por mes</span>
                      <b className="block font-pub-serif text-lg text-pub-lime">{formatMoney(p.cuota ?? 0)}<span className="text-xs font-normal text-pub-on-night-dim"> / mes</span></b>
                    </p>
                  </motion.div>
                );
              })}
            </AnimatePresence>
          </div>
        )}
      </div>

      {cambio && !chosen && onCancel && (
        <button type="button" onClick={onCancel} className="min-h-10 shrink-0 text-sm text-pub-on-night-dim underline-offset-4 transition hover:text-pub-on-night hover:underline">Volver sin cambiar</button>
      )}

      <AnimatePresence>
        {chosen && (
          <motion.div key="detalle" className="flex max-h-[44%] w-full shrink-0 flex-col gap-2" initial={reduced ? false : { opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.5, ease: EASE, delay: reduced ? 0 : 0.5 }}>
            <ul className="min-h-0 space-y-1.5 overflow-y-auto rounded-2xl border border-pub-line-dark p-3 text-left text-sm">
              {chosen.beneficios.map((b, i) => (
                <motion.li key={`${i}-${b}`} className="flex items-start gap-2 leading-snug" initial={reduced ? false : { opacity: 0, x: -16 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.7 + i * 0.08, duration: 0.4, ease: EASE }}>
                  <Check className="mt-0.5 size-4 shrink-0 text-pub-lime" aria-hidden />{b}
                </motion.li>
              ))}
            </ul>
            {error && <p role="alert" className="rounded-xl bg-red-400/10 px-3 py-2 text-sm text-red-300">{error}</p>}
            <button type="button" disabled={busy} onClick={confirm} className="inline-flex min-h-12 w-full shrink-0 items-center justify-center gap-2 rounded-full bg-pub-lime px-6 text-base font-semibold text-pub-night transition hover:brightness-95 active:scale-[.97] disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pub-lime">
              {busy && <Loader2 className="size-5 animate-spin" aria-hidden />}{cambio && chosen.slug === me.membershipSlug ? "Seguir con esta membresía" : "Confirmar Membresía"}
            </button>
            <button type="button" disabled={busy} onClick={() => setSel(null)} className="min-h-9 shrink-0 text-sm text-pub-on-night-dim underline-offset-4 transition hover:text-pub-on-night hover:underline">Ver las otras membresías</button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
