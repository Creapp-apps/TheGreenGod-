"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, animate, motion, useReducedMotion } from "motion/react";
import { useBrandIdentity } from "@/components/brand/brand-identity";
import { ingresar, ingresarSoloDni, solicitarCodigo } from "@/app/paciente/actions";

// Ingreso del paciente: fondo de anillos orbitales con paralaje, tarjeta de vidrio y un campo que se parte en casilleros
// para el código (y se vuelve a unir con un tilde al entrar). Con PATIENT_CODE_REQUIRED=0 el campo no se parte: solo DNI.

const ERRORS: Record<string, string> = {
  dni_invalido: "Revisá el DNI: tiene 7 u 8 números.",
  limite: "Hiciste muchos intentos. Esperá un rato y probá de nuevo.",
  invalido: "Ese código no es correcto o venció. Pedí uno nuevo.",
  bloqueado: "Demasiados intentos con ese código. Pedí uno nuevo.",
  error: "No pudimos hacerlo ahora. Probá de nuevo en un momento.",
};

type Phase = "dni" | "enviando" | "dividiendo" | "codigo" | "verificando" | "rechazado" | "listo";

const N = 6;
const RESEND_SECONDS = 5 * 60;
const FIELD = 64;
const RADIUS = 16;
const RING_RADII = [300, 372, 452, 542, 644, 758, 884, 1000];
const EASE = [0.22, 1, 0.36, 1] as const;
const HEAD_MASK = "radial-gradient(ellipse 33.6% 40.7% at 50% 54.7%, #000 97%, transparent 100%)";
const LIME = "var(--color-pub-lime)";
const NIGHT = "var(--color-pub-night)";
const mix = (c: string, p: number) => `color-mix(in oklab, ${c} ${p}%, transparent)`;

const keyframes = `
@keyframes pl-orbit { to { transform: rotate(360deg) } }
@keyframes pl-wave { 0% { transform: scale(1); opacity: 0 } 10% { opacity: .55 } 100% { transform: scale(3.3); opacity: 0 } }
@keyframes pl-caret { 0%, 55% { opacity: 1 } 56%, 100% { opacity: 0 } }
@keyframes pl-spin { to { transform: rotate(360deg) } }
`;

function Rings({ boost }: { boost: boolean }) {
  return (
    <svg viewBox="0 0 2000 2000" aria-hidden="true" className="absolute top-1/2 left-1/2 size-[125vmax] max-w-none -translate-x-1/2 -translate-y-1/2 [transform:translate(calc(-50%+var(--tx,0px)),calc(-50%+var(--ty,0px)))] transition-opacity duration-700" style={{ opacity: boost ? 1 : 0.8 }}>
      <defs>
        <linearGradient id="pl-arc" gradientUnits="userSpaceOnUse" x1="300" y1="300" x2="1700" y2="1700">
          <stop style={{ stopColor: LIME }} />
          <stop offset=".6" style={{ stopColor: mix(LIME, 45) }} />
          <stop offset="1" style={{ stopColor: mix(LIME, 15) }} />
        </linearGradient>
      </defs>
      <circle cx="1000" cy="1000" r="300" fill="none" strokeWidth="2" style={{ stroke: mix(LIME, 70), transformOrigin: "1000px 1000px", animation: "pl-wave 7s ease-out infinite" }} />
      <circle cx="1000" cy="1000" r="300" fill="none" strokeWidth="2" style={{ stroke: mix(LIME, 70), transformOrigin: "1000px 1000px", animation: "pl-wave 7s ease-out 3.5s infinite" }} />
      {RING_RADII.map((r, i) => {
        const len = 9 + (i % 3) * 5;
        return (
          <g key={r}>
            <circle cx="1000" cy="1000" r={r} fill="none" strokeWidth="2.5" style={{ stroke: mix(LIME, 17) }} />
            <circle
              cx="1000" cy="1000" r={r} fill="none" strokeWidth="5" strokeLinecap="round" pathLength={100} strokeDasharray={`${len} ${100 - len}`}
              stroke="url(#pl-arc)"
              style={{ transformOrigin: "1000px 1000px", animation: `pl-orbit ${38 + i * 12}s linear ${-i * 7.3}s infinite ${i % 2 ? "reverse" : "normal"}` }}
            />
          </g>
        );
      })}
    </svg>
  );
}

function Spinner() {
  return (
    <svg viewBox="0 0 16 16" className="size-5" fill="none" aria-hidden="true" style={{ animation: "pl-spin .7s linear infinite" }}>
      <circle cx="8" cy="8" r="6" stroke="currentColor" strokeOpacity=".25" strokeWidth="1.75" />
      <path d="M14 8a6 6 0 0 0-6-6" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
    </svg>
  );
}

export function LoginPortal({ sinCodigo = false }: { sinCodigo?: boolean }) {
  const router = useRouter();
  const brand = useBrandIdentity();
  const logo = brand.markUrl ?? brand.wordmarkUrl;
  const headOnly = !!brand.markUrl && /green\s*god/i.test(brand.name);
  // `useReducedMotion` vale null en el servidor: se lee recién al montar para que el HTML coincida al hidratar.
  const prefersReduced = useReducedMotion() ?? false;
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
  }, []);
  const reduced = mounted && prefersReduced;
  const [phase, setPhase] = useState<Phase>("dni");
  const [dni, setDni] = useState("");
  const [code, setCode] = useState("");
  const [message, setMessage] = useState("");
  const [focused, setFocused] = useState<"dni" | "code" | null>(null);
  const [hover, setHover] = useState(false);
  const [resent, setResent] = useState(false);
  const [canales, setCanales] = useState<string[]>(["email"]);
  const [secs, setSecs] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const codeInput = useRef<HTMLInputElement>(null);
  const dniInput = useRef<HTMLInputElement>(null);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const later = (ms: number, fn: () => void) => { timers.current.push(setTimeout(fn, reduced ? Math.min(ms, 60) : ms)); };

  useEffect(() => () => timers.current.forEach(clearTimeout), []);

  // Cuenta regresiva para poder pedir otro código (5 minutos desde el último envío).
  useEffect(() => {
    if (secs <= 0) return;
    const t = setTimeout(() => setSecs((x) => x - 1), 1000);
    return () => clearTimeout(t);
  }, [secs]);

  // Paralaje suave de los anillos con el puntero.
  useEffect(() => {
    const el = root.current;
    if (!el || reduced) return;
    let frame = 0, px = 0, py = 0, tx = 0, ty = 0;
    const move = (e: PointerEvent) => { tx = (e.clientX / window.innerWidth) * 2 - 1; ty = (e.clientY / window.innerHeight) * 2 - 1; };
    const tick = () => {
      px += (tx - px) * 0.05; py += (ty - py) * 0.05;
      el.style.setProperty("--tx", `${px * -14}px`);
      el.style.setProperty("--ty", `${py * -10}px`);
      frame = requestAnimationFrame(tick);
    };
    window.addEventListener("pointermove", move);
    frame = requestAnimationFrame(tick);
    return () => { window.removeEventListener("pointermove", move); cancelAnimationFrame(frame); };
  }, [reduced]);

  const shake = () => { if (!reduced && track.current) animate(track.current, { x: [0, -7, 6, -4, 3, 0] }, { duration: 0.34, ease: "easeOut" }); };
  const fail = (key: string, text?: string) => { setMessage(text ?? ERRORS[key] ?? ERRORS.error); shake(); };

  const split = phase === "dividiendo" || phase === "codigo" || phase === "verificando" || phase === "rechazado";
  const done = phase === "listo";
  const busy = phase === "enviando" || phase === "dividiendo" || phase === "verificando" || done;
  const rim = done ? LIME : phase === "rechazado" ? "var(--color-destructive, #f87171)" : mix(LIME, focused ? 80 : 32);

  async function submitDni() {
    if (phase !== "dni") return;
    if (dni.length < 7) { fail("dni_invalido"); dniInput.current?.focus(); return; }
    setMessage("");
    setPhase("enviando");
    if (sinCodigo) {
      const r = await ingresarSoloDni(dni).catch(() => ({ ok: false as const, error: "error" as const }));
      if (!r.ok) { setPhase("dni"); fail(r.error, r.error === "invalido" ? "No encontramos ese DNI entre los socios activos." : undefined); return; }
      setPhase("listo");
      later(1100, () => router.refresh());
      return;
    }
    const r = await solicitarCodigo(dni).catch(() => ({ ok: false as const, error: "error" as const }));
    if (!r.ok) { setPhase("dni"); fail(r.error); return; }
    setCanales(r.canales);
    setSecs(RESEND_SECONDS);
    setPhase("dividiendo");
    later(650, () => { setPhase("codigo"); codeInput.current?.focus({ preventScroll: true }); });
  }

  async function submitCode(digits: string) {
    if (phase !== "codigo") return;
    if (digits.length < N) { fail("invalido", "Ingresá los 6 números."); codeInput.current?.focus(); return; }
    setMessage("");
    setPhase("verificando");
    const r = await ingresar(dni, digits).catch(() => ({ ok: false as const, error: "error" as const }));
    if (!r.ok) {
      setPhase("rechazado");
      fail(r.error);
      later(650, () => { setCode(""); setPhase("codigo"); codeInput.current?.focus({ preventScroll: true }); });
      return;
    }
    setPhase("listo");
    later(1100, () => router.refresh());
  }

  function typeCode(value: string) {
    if (phase !== "codigo" && phase !== "dividiendo") return;
    const digits = value.replace(/\D/g, "").slice(0, N);
    setMessage("");
    setCode(digits);
    if (digits.length === N && phase === "codigo") void submitCode(digits);
  }

  function back() {
    if (phase !== "codigo") return;
    setMessage(""); setCode(""); setPhase("dni");
    later(500, () => dniInput.current?.focus({ preventScroll: true }));
  }

  async function resend() {
    if (secs > 0 || phase !== "codigo") return;
    const r = await solicitarCodigo(dni).catch(() => null);
    if (!r || !r.ok) { fail(r?.error ?? "error"); return; }
    setCanales(r.canales);
    setSecs(RESEND_SECONDS);
    setResent(true);
    later(3000, () => setResent(false));
    codeInput.current?.focus({ preventScroll: true });
  }

  const destino = canales.includes("whatsapp") ? "tu número de WhatsApp y a tu email" : "tu email";
  const clock = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}`;

  const title = split || (done && !sinCodigo) ? "Verificación" : "Portal de Socio";
  const subtitle = done ? "Listo, ya estás adentro." : split ? `Te enviaremos un código de 6 cifras a ${destino}.` : "Ingresa tu DNI.";
  const buttonLabel = phase === "enviando" ? "Un momento" : phase === "verificando" ? "Verificando" : done ? "Entrando" : split ? "Verificar" : sinCodigo ? "Entrar" : "Recibir código";

  return (
    <div ref={root} className="m-auto w-full">
      <style>{keyframes}</style>

      {/* Fondo: resplandor + anillos orbitales. Ocupa toda la pantalla, detrás del contenido. */}
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-0 overflow-hidden">
        <div className="absolute inset-0" style={{ background: `radial-gradient(60% 50% at 50% 48%, ${mix(LIME, 13)}, transparent 70%)` }} />
        <Rings boost={hover || split} />
        <div className="absolute inset-0" style={{ background: `radial-gradient(80% 70% at 50% 50%, transparent 40%, ${NIGHT} 100%)` }} />
      </div>

      <form
        noValidate
        onSubmit={(e) => { e.preventDefault(); if (split) void submitCode(code); else void submitDni(); }}
        className="relative z-10 mx-auto w-full max-w-sm rounded-[28px] border border-pub-on-night/15 bg-pub-night-2/55 p-7 shadow-[inset_0_1px_0_0_color-mix(in_oklab,var(--color-pub-on-night)_18%,transparent),0_40px_90px_-30px_rgb(0_0_0/.7)] backdrop-blur-2xl backdrop-saturate-150 max-[380px]:p-5"
      >
        {/* Logo de la ONG; sin logo cargado, su nombre. Nunca un gráfico genérico. */}
        <motion.div
          className="mx-auto mb-4 flex h-36 items-center justify-center"
          initial={reduced ? false : { opacity: 0, y: 12, scale: 0.92 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 0.6, ease: EASE }}
        >
          {logo && headOnly ? (
            // El isotipo de The Green God trae el texto en arco arriba: se muestra solo la cabeza (máscara elíptica sobre el PNG de 512×393).
            <div className="relative h-36 w-40" style={{ filter: `drop-shadow(0 8px 26px ${mix(LIME, 38)})` }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={logo}
                alt={brand.name}
                className="absolute max-w-none"
                style={{ width: 246, left: -41, top: -26, maskImage: HEAD_MASK, WebkitMaskImage: HEAD_MASK }}
              />
            </div>
          ) : logo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={logo} alt={brand.name} className="max-h-32 w-auto max-w-[14rem] object-contain" style={{ filter: `drop-shadow(0 8px 24px ${mix(LIME, 35)})` }} />
          ) : (
            <span className="line-clamp-2 max-w-[14rem] text-center font-pub-serif text-2xl font-semibold leading-tight">{brand.name}</span>
          )}
        </motion.div>

        <div className="space-y-1.5 text-center">
          <AnimatePresence mode="wait" initial={false}>
            <motion.h1 key={title} className="font-pub-serif text-3xl font-semibold tracking-tight" initial={{ opacity: 0, y: reduced ? 0 : 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: reduced ? 0 : -4, transition: { duration: 0.1 } }} transition={{ duration: 0.22, ease: EASE }}>{title}</motion.h1>
          </AnimatePresence>
          <AnimatePresence mode="wait" initial={false}>
            <motion.p key={subtitle} className="text-pretty text-pub-on-night-dim" initial={{ opacity: 0, y: reduced ? 0 : 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, transition: { duration: 0.1 } }} transition={{ duration: 0.22, ease: EASE }}>{subtitle}</motion.p>
          </AnimatePresence>
        </div>

        {/* Un campo que se parte en 6 casilleros: unido para el DNI, separado para el código. */}
        <div className="mt-7">
          <label htmlFor="pl-field" className="mb-2 block text-sm font-medium text-pub-on-night-dim">
            <AnimatePresence mode="wait" initial={false}>
              <motion.span key={split ? "c" : "d"} className="block" initial={{ opacity: 0, y: reduced ? 0 : 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, transition: { duration: 0.08 } }} transition={{ duration: 0.2 }}>
                {split ? "Código de verificación" : "DNI"}
              </motion.span>
            </AnimatePresence>
          </label>

          <div ref={track} className="relative" style={{ height: FIELD }}>
            <span aria-hidden="true" className="pointer-events-none absolute inset-0 rounded-2xl transition-[box-shadow,opacity] duration-300" style={{ opacity: split || done ? 0 : 1, boxShadow: `inset 0 0 0 ${focused === "dni" ? 2 : 1.5}px ${focused === "dni" ? LIME : rim}${focused === "dni" ? `, 0 0 0 4px ${mix(LIME, 22)}` : ""}` }} />
            <motion.div className="absolute inset-0 flex" aria-hidden="true" initial={false} animate={{ gap: split ? 10 : 0 }} transition={reduced ? { duration: 0 } : { type: "spring", stiffness: 380, damping: 26, delay: split ? 0 : 0.05 }}>
              {Array.from({ length: N }, (_, j) => {
                const edge = !split;
                const left = j === 0 ? RADIUS : edge ? 0 : RADIUS;
                const right = j === N - 1 ? RADIUS : edge ? 0 : RADIUS;
                const digit = code[j];
                const active = phase === "codigo" && focused === "code" && j === Math.min(code.length, N - 1);
                return (
                  <motion.div
                    key={j}
                    className="relative flex-1"
                    initial={false}
                    animate={{
                      borderRadius: `${left}px ${right}px ${right}px ${left}px`,
                                            backgroundColor: done ? LIME : mix(LIME, split ? 9 : 8),
                      boxShadow: split || done ? `inset 0 0 0 ${active ? 2 : 1.5}px ${active ? LIME : rim}${active ? `, 0 0 0 4px ${mix(LIME, 22)}` : ""}` : "inset 0 0 0 0px transparent",
                    }}
                    transition={reduced ? { duration: 0 } : { type: "spring", stiffness: 380, damping: 26, delay: split ? j * 0.045 : done ? j * 0.03 : 0 }}
                  >
                    <AnimatePresence initial={false}>
                      {digit && split && !done && (
                        <motion.span key={digit + j} className={`absolute inset-0 grid place-items-center text-2xl leading-none font-semibold tabular-nums ${phase === "rechazado" ? "text-red-300" : ""}`} initial={{ opacity: 0, y: reduced ? 0 : 10, scale: 0.7 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, scale: 0.6, transition: { duration: 0.12 } }} transition={{ type: "spring", stiffness: 520, damping: 26 }}>{digit}</motion.span>
                      )}
                    </AnimatePresence>
                    {active && !digit && <span className="absolute top-1/2 left-1/2 -mt-3 h-6 w-0.5 -translate-x-1/2 rounded-full" style={{ background: LIME, animation: reduced ? undefined : "pl-caret 1.1s step-end infinite" }} />}
                  </motion.div>
                );
              })}
            </motion.div>

            {/* DNI: texto grande sobre el campo unido. */}
            <input
              ref={dniInput}
              id="pl-field"
              inputMode="numeric"
              autoComplete="off"
              autoFocus
              aria-label="DNI"
              value={dni}
              disabled={busy || split}
              tabIndex={split ? -1 : undefined}
              onChange={(e) => { setDni(e.target.value.replace(/\D/g, "").slice(0, 8)); setMessage(""); }}
              onFocus={() => setFocused("dni")}
              onBlur={() => setFocused((f) => (f === "dni" ? null : f))}
              placeholder="00000000"
              className={`absolute inset-0 size-full rounded-2xl bg-transparent px-4 text-center text-2xl font-semibold tracking-[0.3em] text-pub-on-night caret-pub-lime outline-none transition-[opacity,transform] duration-100 placeholder:font-normal placeholder:text-pub-on-night-dim/40 ${split || done ? "pointer-events-none scale-95 opacity-0" : ""}`}
            />

            {/* Código: el input real queda invisible encima; los casilleros muestran los números. */}
            <input
              ref={codeInput}
              inputMode="numeric"
              pattern="[0-9]*"
              autoComplete="one-time-code"
              aria-label="Código de 6 números"
              value={code}
              tabIndex={split ? undefined : -1}
              aria-hidden={split ? undefined : true}
              onChange={(e) => typeCode(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Escape") back(); }}
              onFocus={() => setFocused("code")}
              onBlur={() => setFocused((f) => (f === "code" ? null : f))}
              className={`absolute inset-0 size-full cursor-text bg-transparent text-transparent caret-transparent outline-none selection:bg-transparent ${split && !done ? "" : "pointer-events-none"}`}
            />

            {/* Tilde que se dibuja cuando el campo se vuelve a unir. */}
            {done && (
              <motion.div aria-hidden="true" className="pointer-events-none absolute inset-0 flex items-center justify-center gap-2 text-lg font-semibold" style={{ color: NIGHT }} initial={{ opacity: 0, scale: reduced ? 1 : 0.9 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.3, delay: reduced ? 0 : 0.25, ease: EASE }}>
                <svg viewBox="0 0 16 16" className="size-6" fill="none">
                  <motion.path d="M3.2 8.4l3.1 3.1 6.5-7" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" initial={{ pathLength: reduced ? 1 : 0 }} animate={{ pathLength: 1 }} transition={{ duration: reduced ? 0 : 0.35, delay: reduced ? 0 : 0.3 }} />
                </svg>
                Verificado
              </motion.div>
            )}
          </div>

          <div role="alert" className="min-h-7">
            <AnimatePresence initial={false}>
              {message && <motion.p key={message} className="pt-2 text-sm text-red-300" initial={{ opacity: 0, y: -3 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, transition: { duration: 0.12 } }}>{message}</motion.p>}
            </AnimatePresence>
          </div>
        </div>

        <button
          type="submit"
          disabled={busy}
          onPointerEnter={() => setHover(true)}
          onPointerLeave={() => setHover(false)}
          className="relative mt-1 flex w-full items-center justify-center gap-2 overflow-hidden rounded-2xl bg-pub-lime text-base font-semibold text-pub-night shadow-[inset_0_1px_0_0_rgb(255_255_255/.45),0_14px_34px_-12px_color-mix(in_oklab,var(--color-pub-lime)_65%,transparent)] transition-[filter,transform] hover:brightness-95 active:scale-[.98] disabled:pointer-events-none disabled:opacity-80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pub-lime"
          style={{ height: FIELD }}
        >
          {busy && !done && <Spinner />}
          {buttonLabel}
        </button>

        <div className="mt-5 flex min-h-6 flex-col items-center justify-center gap-2 text-center text-sm text-pub-on-night-dim">
          {split && !done ? (
            <>
              <p aria-live="polite">{resent ? "Te reenviamos el código." : secs > 0 ? `Podrás pedir otro código en ${clock}` : "Ya podés pedir otro código."}</p>
              <button type="button" onClick={resend} disabled={phase !== "codigo" || secs > 0} className="underline underline-offset-4 hover:text-pub-on-night disabled:no-underline disabled:opacity-45">No recibí ningún código, reenviar</button>
              <button type="button" onClick={back} disabled={phase !== "codigo"} className="underline underline-offset-4 hover:text-pub-on-night disabled:opacity-50">Cambiar el DNI</button>
            </>
          ) : (
            <span className="text-xs">Solo para socios y pacientes dados de alta.</span>
          )}
        </div>
      </form>
    </div>
  );
}
