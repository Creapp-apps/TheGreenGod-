"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { ArrowLeft, Check, ChevronDown, Copy, FileText, Loader2, MapPin, Minus, Plus, Store, Truck, UploadCloud, X } from "lucide-react";
import { adjuntarComprobante, catalogoPaciente, confirmarRetiro, crearPedido, datosDeEnvio, elegirMembresia, datosDePago, finalizarPedido, planesPaciente, type PatientPlan, type PatientStrain, type PaymentInfo, type ShippingData } from "@/app/paciente/pedido-actions";
import { formatGrams, formatMoney, MAX_QTY_PER_LINE, type CartItem } from "@/lib/paciente/orders";
import { PlanPicker } from "./plan-picker";
import { compressForUpload, UploadCompressError } from "@/lib/files/compress-upload";
import { PROOF_ACCEPT, PROOF_MAX_BYTES, PROOF_PICK_MAX_BYTES } from "@/lib/turnos/payment-proof";
import { matchesAccept } from "@/components/ui/file-upload-card";
import { TYPE_LABEL, type StrainType } from "@/lib/catalogo/strain";
import type { PatientView } from "./patient-app";
import { ThermalPrinter } from "@/components/ui/thermal-printer";
import { useBrandIdentity } from "@/components/brand/brand-identity";
import { BeamComposer, type BeamPhase } from "./beam-composer";

type Line = { text: string; who: "bot" | "me" };
type Stage = "bienvenida" | "membresia" | "plan" | "catalogo" | "detalle" | "agregado" | "resumen" | "entrega" | "envio" | "creando" | "pago" | "listo" | "listoRetiro";

const btn = "inline-flex min-h-12 items-center justify-center gap-2 rounded-full px-6 text-base font-semibold transition active:scale-[.97] disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pub-lime";
const primary = `${btn} bg-pub-lime text-pub-night hover:brightness-95`;
const ghost = `${btn} border border-pub-line-dark text-pub-on-night hover:border-pub-lime`;
const QUICK = [10, 20, 30, 40];
const DEFAULT_QTY = 20;
const typeLabel = (t: string) => TYPE_LABEL[t as StrainType] ?? t;

const HINT: Record<Stage, string> = {
  bienvenida: "Tocá el botón para empezar",
  membresia: "¿Seguís con tu membresía o la actualizás?",
  plan: "Elegí el plan que mejor te acompañe",
  catalogo: "Elegí una genética de la lista",
  detalle: "Elegí cuántos gramos querés",
  agregado: "¿Sumás otra genética o terminamos?",
  resumen: "Revisá tu pedido y confirmalo",
  entrega: "¿Retirás en la sede o te lo enviamos?",
  envio: "Revisá tus datos y confirmá el envío",
  creando: "Generando tu orden…",
  pago: "Subí el comprobante de pago",
  listo: "¡Pedido recibido!",
  listoRetiro: "¡Pedido recibido!",
};

const ERR: Record<string, string> = {
  sesion: "Tu sesión venció. Volvé a ingresar.",
  genetica_no_disponible: "Una de las genéticas ya no está disponible. Volvé al catálogo.",
  cantidad_invalida: "Revisá las cantidades.",
  vacio: "Tu pedido está vacío.",
  plan_incompleto: "Para confirmar, repartí todos los gramos de tu plan entre las genéticas.",
  plan_no_disponible: "Ese plan ya no está disponible. Elegí otro.",
  error: "No pudimos hacerlo ahora. Probá de nuevo.",
  archivo_grande: "El archivo pesa demasiado. Probá con otra foto.",
  tipo_no_permitido: "Subí una foto (JPG, PNG, WebP) o un PDF.",
  archivo_invalido: "No pudimos leer el archivo. Probá con otro.",
  sin_comprobante: "Subí el comprobante de pago para finalizar.",
};

/** Chat simulado y guiado: el paciente solo elige entre opciones (nunca escribe), de la bienvenida al comprobante de pago. */
export function DispenseChat({ me, onExit }: { me: PatientView; onExit: () => void }) {
  const [stage, setStage] = useState<Stage>("bienvenida");
  const [log, setLog] = useState<Line[]>([{ who: "bot", text: `¡Hola ${me.firstName}! Espero que estés muy bien 🌿` }, { who: "bot", text: "Te acompaño a armar tu pedido de dispensa. ¿Empezamos?" }]);
  const [catalog, setCatalog] = useState<PatientStrain[] | null>(null);
  const [cart, setCart] = useState<CartItem[]>([]);
  const [current, setCurrent] = useState<PatientStrain | null>(null);
  const [qty, setQty] = useState(DEFAULT_QTY);
  const [photo, setPhoto] = useState(0);
  const [order, setOrder] = useState<{ id: string; number: string; total: number } | null>(null);
  const [ship, setShip] = useState<ShippingData | null>(null);
  const [plans, setPlans] = useState<PatientPlan[] | null>(null);
  const [plan, setPlan] = useState<PatientPlan | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion() ?? false;
  // La luz «habla» un instante cada vez que el asistente suma un mensaje.
  const [speaking, setSpeaking] = useState(true);
  useEffect(() => {
    if (!speaking) return;
    const t = setTimeout(() => setSpeaking(false), 1600);
    return () => clearTimeout(t);
  }, [speaking]);
  const phase: BeamPhase = busy || stage === "creando" ? "thinking" : speaking ? "speaking" : stage === "listo" || stage === "listoRetiro" ? "idle" : "listening";

  useEffect(() => {
    end.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [log, stage, current, cart.length]);

  const say = useCallback((...l: Line[]) => {
    setLog((x) => [...x, ...l]);
    if (l.some((m) => m.who === "bot")) setSpeaking(true);
  }, []);
  const byId = (id: string) => catalog?.find((s) => s.id === id);
  const used = cart.reduce((n, i) => n + i.quantity, 0);
  const left = plan ? Math.max(0, plan.gramos - used) : 0;
  const brand = useBrandIdentity();
  // Ticket de la orden, para la impresora del cierre. Una línea por renglón (ver el marcado en ui/thermal-printer).
  const slip = order
    ? [
        `# ${brand.name.toUpperCase().slice(0, 24)}`,
        "^Orden de dispensa",
        "=",
        `Orden | ${order.number}`,
        `Socio | ${me.firstName.slice(0, 16)}`,
        `Fecha | ${new Date().toLocaleString("es-AR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}`,
        "-",
        ...cart.flatMap((i) => {
          const st = byId(i.strainId);
          return st ? [`${st.name.slice(0, 18)} | ${formatGrams(i.quantity)}`] : [];
        }),
        "-",
        `Plan | ${(plan?.nombre ?? "").slice(0, 16)}`,
        `* CUOTA | ${formatMoney(order.total)}`,
        "=",
        "^Pago por verificar",
        "^Te avisamos cuando",
        "^este listo para retirar",
        "# Gracias!",
      ]
    : [];

  async function openPlans() {
    setError(null);
    say({ who: "me", text: me.membershipSlug ? "Empezar mi pedido" : "Elegir mi plan" });
    setBusy(true);
    try {
      const p = plans ?? (await planesPaciente());
      setPlans(p);
      // Con la membresía ya elegida en el portal se le confirma en vez de volver a pedírsela.
      const mine = p.find((x) => x.slug === me.membershipSlug);
      if (mine) {
        say({ who: "bot", text: `Actualmente tenés la membresía ${mine.nombre}, con tu dispensa mensual correspondiente a ${formatGrams(mine.gramos)}. ¿Estás de acuerdo o querés actualizar tu membresía?` });
        setStage("membresia");
        return;
      }
      say({ who: "bot", text: p.length ? "Estos son los planes de la asociación. Cada uno cubre una cantidad mensual y se abona por adelantado. Elegí el que mejor acompañe tu tratamiento." : "Por ahora no hay planes disponibles. Probá más tarde." });
      if (p.length) setStage("plan");
    } catch {
      setError(ERR.sesion);
    } finally {
      setBusy(false);
    }
  }

  /** Cambia la membresía desde el chat (queda guardada para el socio) y sigue el pedido con el plan nuevo. */
  async function updatePlan(p: PatientPlan) {
    setBusy(true);
    setError(null);
    const r = await elegirMembresia(p.slug);
    setBusy(false);
    if (!r.ok) {
      setError(r.error === "sesion" ? ERR.sesion : "No pudimos actualizar tu membresía. Probá de nuevo.");
      return;
    }
    await pickPlan(p);
  }

  async function pickPlan(p: PatientPlan) {
    setError(null);
    say({ who: "me", text: `Plan ${p.nombre}` }, { who: "bot", text: `Plan ${p.nombre}: ${formatGrams(p.gramos)} al mes. Repartí tus gramos entre las genéticas que quieras.` });
    setBusy(true);
    try {
      setCatalog(await catalogoPaciente(p.slug));
      setPlan(p);
      setCart([]);
      setStage("catalogo");
    } catch {
      setError(ERR.sesion);
    } finally {
      setBusy(false);
    }
  }

  function openStrain(s: PatientStrain) {
    setCurrent(s);
    setQty(Math.max(1, Math.min(DEFAULT_QTY, left)));
    setPhoto(0);
    say({ who: "me", text: s.name }, { who: "bot", text: `${s.name}. Te quedan ${formatGrams(left)} de tu plan. ¿Cuántos gramos querés?` });
    setStage("detalle");
  }

  function addToCart() {
    if (!current) return;
    setCart((c) => {
      const has = c.find((i) => i.strainId === current.id);
      return has ? c.map((i) => (i.strainId === current.id ? { ...i, quantity: Math.min(MAX_QTY_PER_LINE, i.quantity + qty) } : i)) : [...c, { strainId: current.id, quantity: qty }];
    });
    say({ who: "me", text: `${formatGrams(qty)} de ${current.name}` }, { who: "bot", text: "¡Agregado! ¿Querés sumar otra genética o terminamos?" });
    setStage("agregado");
  }

  function confirm() {
    setError(null);
    say({ who: "me", text: "Confirmar pedido" }, { who: "bot", text: "¿Pasás a buscarlo por la sede de la ONG o te lo enviamos a domicilio?" });
    setStage("entrega");
  }

  /** Retiro en la sede: se crea el pedido y queda para coordinar, sin pago por adelantado. */
  async function pickup() {
    setError(null);
    setShip(null);
    setStage("creando");
    say({ who: "me", text: "Dale, paso a buscarlo" });
    const r = await crearPedido(cart, "retiro", plan?.slug);
    const done = r.ok ? await confirmarRetiro(r.orderId) : null;
    if (!r.ok || !done?.ok) {
      setError(ERR[r.ok ? (done && !done.ok ? done.error : "error") : r.error] ?? ERR.error);
      setStage("entrega");
      return;
    }
    setOrder({ id: r.orderId, number: r.number, total: r.total });
    say({ who: "bot", text: `¡Excelente ${me.firstName}! En breve se comunican con vos para coordinar el retiro 🌿` });
    setStage("listoRetiro");
  }

  /** Envío: primero se muestran los datos para que los verifique. */
  async function askShipping() {
    setError(null);
    say({ who: "me", text: "Enviar a domicilio" }, { who: "bot", text: "Perfecto. Revisá que tus datos de contacto y tu dirección estén bien: a ahí te lo enviamos." });
    setBusy(true);
    try {
      setShip(await datosDeEnvio());
      setStage("envio");
    } catch {
      setError(ERR.sesion);
    } finally {
      setBusy(false);
    }
  }

  async function confirmShipping() {
    setError(null);
    setStage("creando");
    say({ who: "me", text: "Confirmar envío" });
    const r = await crearPedido(cart, "envio", plan?.slug);
    if (!r.ok) {
      setError(ERR[r.error] ?? ERR.error);
      setStage("envio");
      return;
    }
    setOrder({ id: r.orderId, number: r.number, total: r.total });
    say({ who: "bot", text: `Listo, generé tu orden N° ${r.number} por ${formatMoney(r.total)}. Los envíos se abonan POR ADELANTADO: para despacharlo necesitamos tu pago y el comprobante. Te llevo al pago…` });
    setTimeout(() => setStage("pago"), 2600);
  }

  const lines = cart.map((i) => ({ ...i, s: byId(i.strainId)! })).filter((l) => l.s);

  return (
    <div className="flex flex-1 flex-col gap-4">
      <header className="flex items-center gap-3">
        {stage !== "pago" && stage !== "listo" && stage !== "listoRetiro" && stage !== "creando" && (
          <button type="button" onClick={onExit} aria-label="Volver al inicio" className="grid size-11 place-items-center rounded-full border border-pub-line-dark hover:border-pub-lime"><ArrowLeft className="size-5" aria-hidden /></button>
        )}
        <h1 className="font-pub-serif text-2xl font-semibold">Dispensarme</h1>
      </header>

      <div className="flex-1 space-y-3" aria-live="polite">
        {log.map((l, i) => (
          <motion.div key={i} initial={reduced ? false : { opacity: 0, y: 10, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }} className={`flex ${l.who === "me" ? "justify-end" : "justify-start"}`}>
            <p className={`max-w-[85%] rounded-3xl px-5 py-3 text-lg leading-snug ${l.who === "me" ? "rounded-br-lg bg-pub-lime text-pub-night" : "rounded-bl-lg border border-pub-on-night/10 bg-pub-night-2/80 text-pub-on-night"}`}>{l.text}</p>
          </motion.div>
        ))}
      </div>

      <BeamComposer phase={phase} hint={HINT[stage]}>
        {error && <p role="alert" className="rounded-xl bg-red-400/10 px-4 py-3 text-red-300">{error}</p>}

        <motion.div key={stage} className="space-y-4" initial={reduced ? false : { opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}>

        {stage === "bienvenida" && (
          <button type="button" disabled={busy} onClick={openPlans} className={`${primary} w-full`}>{busy && <Loader2 className="size-5 animate-spin" aria-hidden />}{me.membershipSlug ? "Empezar mi pedido" : "Elegir mi plan"}</button>
        )}

        {stage === "membresia" && plans && (
          <div className="grid gap-3">
            <button type="button" disabled={busy} onClick={() => { const mine = plans.find((x) => x.slug === me.membershipSlug); if (mine) { say({ who: "me", text: "Estoy de acuerdo" }); void pickPlan(mine); } }} className={`${primary} w-full`}>Estoy de acuerdo</button>
            <button type="button" disabled={busy} onClick={() => { say({ who: "me", text: "Quiero actualizar mi membresía" }, { who: "bot", text: "Elegí la membresía que querés tener. Se guarda para tus próximos pedidos." }); setStage("plan"); }} className={`${ghost} w-full`}>Actualizar mi membresía</button>
          </div>
        )}

        {stage === "plan" && plans && <PlanPicker plans={plans} me={me} onPick={me.membershipSlug ? updatePlan : pickPlan} />}

        {stage === "catalogo" && plan && (
          <>
            <PlanProgress plan={plan} used={used} />
            <div className="grid grid-cols-2 gap-3">
              {catalog?.map((s) => (
                <button key={s.id} type="button" disabled={s.bloqueada || left <= 0} onClick={() => openStrain(s)} className="overflow-hidden disabled:opacity-50 rounded-2xl border border-pub-line-dark bg-pub-night text-left transition hover:border-pub-lime active:scale-[.97]">
                  {s.images[0] ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={s.images[0]} alt="" className="aspect-square w-full object-cover" /> : <div className="aspect-square w-full bg-pub-night-2" />}
                  <div className="p-3">
                    <p className="font-semibold leading-tight">{s.name}</p>
                    <p className="text-sm text-pub-on-night-dim">{s.bloqueada ? (s.bloqueadaPor ? `Disponible desde el plan ${s.bloqueadaPor}` : "No incluida en tu plan") : typeLabel(s.type)}</p>
                  </div>
                </button>
              ))}
            </div>
            {cart.length > 0 && <button type="button" onClick={() => { say({ who: "me", text: "Terminar mi pedido" }, { who: "bot", text: "Este es el resumen de tu pedido. Revisalo y confirmalo." }); setStage("resumen"); }} className={`${primary} w-full`}>Terminar mi pedido ({cart.length})</button>}
          </>
        )}

        {stage === "detalle" && current && (
          <>
            {current.images.length > 0 && (
              <div className="space-y-2">
                <div className="overflow-hidden rounded-2xl">
                  <motion.div className="flex" animate={{ x: `-${photo * 100}%` }} transition={reduced ? { duration: 0 } : { type: "spring", stiffness: 140, damping: 22, mass: 0.9 }}>
                    {current.images.map((src, i) => (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img key={src + i} src={src} alt={i === photo ? current.name : ""} className="aspect-[4/3] w-full shrink-0 object-cover" />
                    ))}
                  </motion.div>
                </div>
                {current.images.length > 1 && (
                  <div className="flex justify-center gap-2">{current.images.map((_, i) => <button key={i} type="button" aria-label={`Foto ${i + 1}`} onClick={() => setPhoto(i)} className="relative grid size-6 place-items-center"><span className="size-3 rounded-full bg-pub-on-night/30" />{i === photo && <motion.span layoutId="photo-dot" transition={{ type: "spring", stiffness: 380, damping: 30 }} className="absolute size-3 rounded-full bg-pub-lime" />}</button>)}</div>
                )}
              </div>
            )}
            <div className="space-y-2">
              <p className="text-sm text-pub-on-night-dim">{typeLabel(current.type)}{current.thc ? ` · THC ${current.thc}` : ""}{current.cbd ? ` · CBD ${current.cbd}` : ""}</p>
              {current.description && <p>{current.description}</p>}
              {[...current.effects, ...current.flavors].length > 0 && <div className="flex flex-wrap gap-2">{[...current.effects, ...current.flavors].map((t) => <span key={t} className="rounded-full border border-pub-line-dark px-3 py-1 text-sm">{t}</span>)}</div>}
            </div>
            <div className="space-y-3">
              <div className="flex items-center justify-center gap-4">
                <button type="button" aria-label="Menos" onClick={() => setQty((q) => Math.max(1, q - 1))} className="grid size-14 place-items-center rounded-full border border-pub-line-dark active:scale-95"><Minus className="size-6" aria-hidden /></button>
                <Grams value={qty} />
                <button type="button" aria-label="Más" onClick={() => setQty((q) => Math.min(MAX_QTY_PER_LINE, left, q + 1))} className="grid size-14 place-items-center rounded-full border border-pub-line-dark active:scale-95"><Plus className="size-6" aria-hidden /></button>
              </div>
              <div className="flex justify-center gap-2">{QUICK.filter((n) => n <= left).map((n) => <button key={n} type="button" onClick={() => setQty(n)} className="relative min-h-11 min-w-14 rounded-full border border-pub-line-dark px-4 font-semibold transition-colors duration-300 active:scale-95">{qty === n && <motion.span layoutId="qty-chip" transition={{ type: "spring", stiffness: 380, damping: 32 }} className="absolute -inset-px rounded-full border border-pub-lime bg-pub-lime/15" />}<span className="relative">{n} g</span></button>)}</div>
              <p className="text-center text-sm text-pub-on-night-dim">Te quedan {formatGrams(left)} de tu plan {plan?.nombre}</p>
            </div>
            <div className="grid gap-2">
              <button type="button" onClick={addToCart} className={primary}>Agregar al pedido</button>
              <button type="button" onClick={() => { say({ who: "me", text: "Volver al catálogo" }); setStage("catalogo"); }} className={ghost}>Volver al catálogo</button>
            </div>
          </>
        )}

        {stage === "agregado" && (
          <div className="grid gap-2">
            <button type="button" onClick={() => { say({ who: "me", text: "Sumar otra genética" }, { who: "bot", text: "Elegí la que quieras sumar." }); setStage("catalogo"); }} className={ghost}>Sumar otra genética</button>
            <button type="button" onClick={() => { say({ who: "me", text: "Terminar mi pedido" }, { who: "bot", text: "Este es el resumen de tu pedido. Revisalo y confirmalo." }); setStage("resumen"); }} className={primary}>Terminar mi pedido</button>
          </div>
        )}

        {(stage === "resumen" || (stage === "creando" && !ship)) && (
          <>
            <ul className="divide-y divide-pub-line-dark">
              {lines.map((l) => (
                <li key={l.strainId} className="flex items-center justify-between gap-3 py-3">
                  <div><p className="font-semibold">{l.s.name}</p><p className="text-sm text-pub-on-night-dim">{formatGrams(l.quantity)}</p></div>
                  <div className="flex items-center gap-3"><button type="button" aria-label={`Quitar ${l.s.name}`} disabled={stage === "creando"} onClick={() => setCart((c) => c.filter((i) => i.strainId !== l.strainId))} className="grid size-9 place-items-center rounded-full border border-pub-line-dark"><X className="size-4" aria-hidden /></button></div>
                </li>
              ))}
            </ul>
            {plan && <PlanProgress plan={plan} used={used} />}
            <p className="flex items-baseline justify-between text-xl"><span>Cuota del plan {plan?.nombre}</span><b className="font-pub-serif text-3xl text-pub-lime">{formatMoney(plan?.cuota ?? 0)}</b></p>
            {left > 0 && <p className="text-center text-sm text-amber-300">Te faltan {formatGrams(left)} para completar tu plan.</p>}
            <div className="grid gap-2">
              <button type="button" disabled={stage === "creando" || left > 0} onClick={confirm} className={primary}>{stage === "creando" && <Loader2 className="size-5 animate-spin" aria-hidden />}Confirmar pedido</button>
              <button type="button" disabled={stage === "creando"} onClick={() => { say({ who: "me", text: "Seguir agregando" }); setStage("catalogo"); }} className={ghost}>Seguir agregando</button>
            </div>
          </>
        )}

        {stage === "entrega" && (
          <div className="grid gap-2">
            <button type="button" onClick={pickup} className={primary}><Store className="size-5" aria-hidden />Dale, paso a buscarlo</button>
            <button type="button" onClick={askShipping} disabled={busy} className={ghost}>{busy ? <Loader2 className="size-5 animate-spin" aria-hidden /> : <Truck className="size-5" aria-hidden />}Enviar a domicilio</button>
            <button type="button" onClick={() => { say({ who: "me", text: "Volver al resumen" }); setStage("resumen"); }} className="text-center text-sm text-pub-on-night-dim underline">Volver al resumen</button>
          </div>
        )}

        {(stage === "envio" || (stage === "creando" && ship)) && ship && (
          <div className="space-y-4">
            <dl className="divide-y divide-pub-line-dark rounded-2xl border border-pub-line-dark px-4">
              {([["Nombre", ship.name], ["DNI", ship.dni], ["Teléfono", ship.phone], ["Email", ship.email], ["Dirección de envío", ship.address]] as const).map(([k, v]) => (
                <div key={k} className="flex items-start justify-between gap-4 py-3"><dt className="text-sm text-pub-on-night-dim">{k}</dt><dd className="text-right font-semibold">{v || "—"}</dd></div>
              ))}
            </dl>
            {!ship.complete && <p className="flex items-start gap-2 rounded-xl bg-amber-300/10 px-4 py-3 text-sm text-amber-200"><MapPin className="mt-0.5 size-4 shrink-0" aria-hidden />Falta tu dirección o un dato de contacto. Avisanos para completarlo, o elegí retirarlo en la sede.</p>}
            <p className="rounded-xl border border-pub-lime/40 bg-pub-lime/10 px-4 py-3 text-sm">Los envíos se abonan <b>por adelantado</b>: al confirmar te pasamos los datos de pago y subís el comprobante.</p>
            <div className="grid gap-2">
              <button type="button" disabled={stage === "creando" || !ship.complete} onClick={confirmShipping} className={primary}>{stage === "creando" && <Loader2 className="size-5 animate-spin" aria-hidden />}Confirmar envío</button>
              <button type="button" disabled={stage === "creando"} onClick={() => { say({ who: "me", text: "Volver" }); setStage("entrega"); }} className={ghost}>Volver</button>
            </div>
          </div>
        )}

        {stage === "listoRetiro" && order && (
          <div className="space-y-4 text-center">
            <span className="mx-auto grid size-16 place-items-center rounded-full bg-pub-lime text-pub-night"><Check className="size-9" strokeWidth={3} aria-hidden /></span>
            <p className="font-pub-serif text-2xl font-semibold">¡Excelente {me.firstName}!</p>
            <p className="text-pub-on-night-dim">Tu pedido {order.number} quedó registrado. En breve se comunican con vos para coordinar el retiro.</p>
            <button type="button" onClick={onExit} className={`${primary} w-full`}>Volver al inicio</button>
          </div>
        )}

        {stage === "pago" && order && <PaymentScreen order={order} onDone={() => setStage("listo")} />}

        {stage === "listo" && order && (
          <div className="space-y-4 text-center">
            <span className="mx-auto grid size-16 place-items-center rounded-full bg-pub-lime text-pub-night"><Check className="size-9" strokeWidth={3} aria-hidden /></span>
            <p className="font-pub-serif text-2xl font-semibold">¡Recibimos tu pedido {order.number}!</p>
            <p className="text-pub-on-night-dim">Verificamos tu pago y te avisamos cuando esté listo para retirar.</p>
            <ThermalPrinter
              lines={slip}
              model="DISPENSA"
              caption="ORDEN DE PEDIDO"
              feedLabel="PAPEL"
              tearLabel="CORTAR"
              width={340}
              speed={7}
              autoTear={0}
              reprint={false}
              body="var(--color-pub-night-2)"
              bodyDark="var(--color-pub-night)"
              color="var(--color-pub-on-night)"
              muted="var(--color-pub-on-night-dim)"
              accent="var(--color-pub-lime)"
              ariaLabel="Ticket de tu orden"
              style={{ height: Math.round(70 + (302 + (slip.length + 1) * 45) * 0.413), minHeight: 0 }}
            />
            <p className="text-sm text-pub-on-night-dim">Tocá CORTAR para arrancar tu ticket.</p>
            <a href={`/paciente/orden/${order.id}?descargar=1`} className={`${ghost} w-full`}><FileText className="size-5" aria-hidden />Descargar mi orden</a>
            <button type="button" onClick={onExit} className={`${primary} w-full`}>Volver al inicio</button>
          </div>
        )}
        <div ref={end} />
        </motion.div>
      </BeamComposer>
    </div>
  );
}

/** Cantidad de gramos: cada cambio sube o baja el número con un deslizamiento suave según el sentido. */
/** Barra «X de N g» del plan. */
function PlanProgress({ plan, used }: { plan: Pick<PatientPlan, "nombre" | "gramos">; used: number }) {
  const pct = Math.min(100, (used / plan.gramos) * 100);
  return (
    <div className="space-y-1.5" aria-label={`${formatGrams(used)} de ${formatGrams(plan.gramos)} de tu plan ${plan.nombre}`}>
      <p className="flex justify-between text-sm"><span className="text-pub-on-night-dim">Plan {plan.nombre}</span><b>{formatGrams(used)} de {formatGrams(plan.gramos)}</b></p>
      <div className="h-2 overflow-hidden rounded-full bg-pub-on-night/15"><div className="h-full rounded-full bg-pub-lime transition-[width] duration-500" style={{ width: `${pct}%` }} /></div>
    </div>
  );
}

function Grams({ value }: { value: number }) {
  const reduced = useReducedMotion() ?? false;
  const [prev, setPrev] = useState(value);
  const [dir, setDir] = useState(1);
  if (value !== prev) {
    setDir(value > prev ? 1 : -1);
    setPrev(value);
  }
  return (
    <div className="relative grid h-12 min-w-32 place-items-center overflow-hidden" aria-live="polite">
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.p
          key={value}
          initial={reduced ? false : { y: dir * 26, opacity: 0, scale: 0.9 }}
          animate={{ y: 0, opacity: 1, scale: 1 }}
          exit={reduced ? undefined : { y: dir * -26, opacity: 0, scale: 0.9 }}
          transition={{ type: "spring", stiffness: 300, damping: 28 }}
          className="font-pub-serif text-4xl font-semibold"
        >
          {formatGrams(value)}
        </motion.p>
      </AnimatePresence>
    </div>
  );
}

/** Datos de pago + comprobante (arrastrar y soltar). Finalizar solo con el comprobante adjunto. */
function PaymentScreen({ order, onDone }: { order: { id: string; number: string; total: number }; onDone: () => void }) {
  const [pay, setPay] = useState<PaymentInfo | null>(null);
  const [proof, setProof] = useState<{ name: string; preview?: string } | null>(null);
  const [state, setState] = useState<"idle" | "uploading" | "finishing">("idle");
  const [error, setError] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const [payOpen, setPayOpen] = useState(true);
  const reduced = useReducedMotion() ?? false;
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => { datosDePago().then(setPay).catch(() => setPay({ alias: null, cbu: null, titular: null })); }, []);
  useEffect(() => () => { if (proof?.preview) URL.revokeObjectURL(proof.preview); }, [proof]);

  async function pick(f: File | undefined) {
    if (!f) return;
    setError(null);
    if (!matchesAccept(f, PROOF_ACCEPT)) return setError(ERR.tipo_no_permitido);
    if (f.size > PROOF_PICK_MAX_BYTES) return setError("El archivo pesa demasiado. Elegí uno de menos de 30 MB.");
    setState("uploading");
    try {
      const send = f.size > PROOF_MAX_BYTES ? (await compressForUpload(f, PROOF_MAX_BYTES)).file : f;
      const fd = new FormData();
      fd.set("file", send);
      const r = await adjuntarComprobante(order.id, fd);
      if (r.ok) setProof({ name: r.name || f.name, preview: f.type.startsWith("image/") ? URL.createObjectURL(f) : undefined });
      else setError(ERR[r.error] ?? ERR.error);
    } catch (e) {
      setError(e instanceof UploadCompressError ? e.message : ERR.error);
    } finally {
      setState("idle");
    }
  }

  async function finish() {
    setState("finishing");
    setError(null);
    const r = await finalizarPedido(order.id);
    if (r.ok) return onDone();
    setError(ERR[r.error] ?? ERR.error);
    setState("idle");
  }

  const copy = (k: string, v: string) => navigator.clipboard?.writeText(v).then(() => { setCopied(k); setTimeout(() => setCopied(null), 1500); }).catch(() => {});
  const rows = [["Alias", pay?.alias], ["CBU / CVU", pay?.cbu], ["Titular", pay?.titular]].filter(([, v]) => v) as [string, string][];

  return (
    <div className="space-y-5">
      <div className="text-center"><p className="text-pub-on-night-dim">Total a pagar · Orden {order.number}</p><p className="font-pub-serif text-4xl font-semibold text-pub-lime">{formatMoney(order.total)}</p><a href={`/paciente/orden/${order.id}`} target="_blank" rel="noopener" className="mt-1 inline-flex min-h-10 items-center gap-1.5 text-sm underline underline-offset-4"><FileText className="size-4" aria-hidden />Ver mi orden (PDF)</a></div>
      <div className="rounded-2xl border border-pub-line-dark">
        <button type="button" onClick={() => setPayOpen((o) => !o)} aria-expanded={payOpen} className="flex w-full items-center justify-between gap-3 p-4 text-left">
          <span className="text-sm font-semibold uppercase tracking-wide text-pub-on-night-dim">Datos para el pago</span>
          <ChevronDown className={`size-5 text-pub-on-night-dim transition-transform duration-300 ${payOpen ? "rotate-180" : ""}`} aria-hidden />
        </button>
        <AnimatePresence initial={false}>
        {payOpen && (
        <motion.div
          key="pago"
          initial={reduced ? false : { height: 0, opacity: 0 }}
          animate={{ height: "auto", opacity: 1 }}
          exit={reduced ? undefined : { height: 0, opacity: 0 }}
          transition={{ height: { type: "spring", stiffness: 220, damping: 30 }, opacity: { duration: 0.3 } }}
          className="overflow-hidden"
        >
        <div className="space-y-2 px-4 pb-4">
        {pay === null ? <Loader2 className="size-5 animate-spin" aria-hidden /> : rows.length === 0 ? <p>Pedile los datos de pago al equipo por WhatsApp y subí acá el comprobante.</p> : rows.map(([k, v]) => (
          <div key={k} className="flex items-center justify-between gap-3"><div className="min-w-0"><p className="text-sm text-pub-on-night-dim">{k}</p><p className="break-all text-lg font-semibold">{v}</p></div><button type="button" onClick={() => copy(k, v)} className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-pub-line-dark px-3 text-sm"><Copy className="size-4" aria-hidden />{copied === k ? "Copiado" : "Copiar"}</button></div>
        ))}
        </div>
        </motion.div>
        )}
        </AnimatePresence>
      </div>

      <input ref={input} type="file" accept={PROOF_ACCEPT} className="sr-only" tabIndex={-1} aria-label="Comprobante de pago" onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ""; }} />
      <button
        type="button"
        onClick={() => input.current?.click()}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); pick(e.dataTransfer.files?.[0]); }}
        disabled={state !== "idle"}
        className={`flex min-h-40 w-full flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed p-5 text-center transition ${proof ? "border-pub-lime bg-pub-lime/10" : over ? "border-pub-lime bg-pub-lime/10" : "border-pub-line-dark"}`}
      >
        {state === "uploading" ? <><Loader2 className="size-8 animate-spin" aria-hidden /><span>Subiendo…</span></> : proof ? (
          <>{proof.preview /* eslint-disable-next-line @next/next/no-img-element */ ? <img src={proof.preview} alt="" className="max-h-28 rounded-lg" /> : <FileText className="size-10" aria-hidden />}<span className="font-semibold text-pub-lime">{proof.name}</span><span className="text-sm text-pub-on-night-dim">Tocá para cambiarlo</span></>
        ) : <><UploadCloud className="size-10" aria-hidden /><span className="text-lg font-semibold">Arrastrá tu comprobante o tocá para elegirlo</span><span className="text-sm text-pub-on-night-dim">Foto o PDF</span></>}
      </button>
      {error && <p role="alert" className="text-red-300">{error}</p>}
      <button type="button" disabled={!proof || state !== "idle"} onClick={finish} className={`${primary} w-full`}>{state === "finishing" && <Loader2 className="size-5 animate-spin" aria-hidden />}Finalizar</button>
    </div>
  );
}
