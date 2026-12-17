"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { ArrowLeft, ArrowUpRight, Download, ExternalLink, FileText, IdCard, LogOut, ReceiptText, Settings, ShoppingBag } from "lucide-react";
import { salir } from "@/app/paciente/actions";
import { misPedidos, planesPaciente, type MyOrder, type PatientPlan } from "@/app/paciente/pedido-actions";
import { misDatos, type MyData } from "@/app/paciente/datos-actions";
import { formatGrams, formatMoney, STATUS_LABEL, type OrderStatus } from "@/lib/paciente/orders";
import { BrandHead } from "./brand-head";
import { DispenseChat } from "./dispense-chat";
import { Typewriter } from "./typewriter";
import { PortalBackdrop } from "./portal-backdrop";
import { DATOS_TABS, seccionesDe, type DatosTabId } from "@/lib/paciente/datos-tabs";
import { MembershipOnboarding } from "./membership-onboarding";

type View = "inicio" | "dispensa" | "datos" | "pedidos" | "ajustes";

export type PatientView = { firstName: string; lastName: string; dni: string; legajo: string | null; phone: string | null; email: string | null; reprocannVence: string | null; /** Plan que eligió (vigente). */ membershipSlug: string | null; /** Primera vez: todavía tiene que elegir su membresía. */ needsMembership: boolean };

const LIME = "var(--color-pub-lime)";
const mix = (c: string, p: number) => `color-mix(in oklab, ${c} ${p}%, transparent)`;
const EASE = [0.22, 1, 0.36, 1] as const;

const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("es-AR", { day: "2-digit", month: "short", year: "numeric", timeZone: "America/Argentina/Buenos_Aires" }) : "");

const glass = "border border-pub-on-night/12 bg-pub-night-2/75 shadow-[inset_0_1px_0_0_color-mix(in_oklab,var(--color-pub-on-night)_14%,transparent),0_24px_60px_-30px_rgb(0_0_0/.7)]";

/** Botón del menú: los cuatro comparten tamaño y estilo. Vidrio fino, ícono en recuadro lima, resplandor suave al pasar. */
/** De dónde llega cada botón (cada uno desde su esquina de la pantalla) antes de acomodarse en el centro. */
const FROM = [
  { x: "-75vw", y: "-60vh" },
  { x: "75vw", y: "-60vh" },
  { x: "-75vw", y: "60vh" },
  { x: "75vw", y: "60vh" },
];

function MenuTile({ icon: Icon, label, hint, onClick, order, accent = false }: { icon: typeof IdCard; label: string; hint: string; onClick: () => void; order: number; accent?: boolean }) {
  const reduced = useReducedMotion() ?? false;
  return (
    <motion.button
      type="button"
      onClick={onClick}
      initial={reduced ? false : { opacity: 0, rotate: order % 2 ? 8 : -8, ...FROM[order] }}
      animate={{ opacity: 1, rotate: 0, x: 0, y: 0 }}
      // Resorte flojo: pasan de largo, rebotan entre sí y se acomodan. La opacidad sube rápido, sin rebote.
      transition={{ type: "spring", stiffness: 150, damping: 11, mass: 1.05, delay: 0.7 + order * 0.12, opacity: { duration: 0.35, delay: 0.7 + order * 0.12 } }}
      className={`group relative flex aspect-[4/3] w-full flex-col justify-between overflow-hidden rounded-[26px] p-5 text-left transition-[border-color,scale] duration-300 hover:border-pub-lime/50 active:scale-[.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pub-lime sm:p-6 ${glass}`}
    >
      {/* Resplandor que se enciende al pasar el mouse. */}
      <span aria-hidden="true" className="absolute inset-0 opacity-0 transition-opacity duration-500 group-hover:opacity-100 group-focus-visible:opacity-100" style={{ background: `radial-gradient(70% 70% at 20% 0%, ${mix(LIME, accent ? 34 : 24)}, transparent 70%)` }} />
      {accent && <span aria-hidden="true" className="absolute inset-0 opacity-70" style={{ background: `radial-gradient(70% 70% at 20% 0%, ${mix(LIME, 14)}, transparent 70%)` }} />}
      <span className="relative flex items-start justify-between">
        <span className="grid size-12 place-items-center rounded-2xl text-pub-night" style={{ background: `linear-gradient(135deg, ${LIME}, ${mix(LIME, 60)})`, boxShadow: `0 10px 24px -10px ${mix(LIME, 60)}` }}>
          <Icon className="size-6" strokeWidth={1.75} aria-hidden />
        </span>
        <ArrowUpRight className="size-5 text-pub-on-night-dim transition-[transform,color] duration-300 group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-pub-lime" aria-hidden />
      </span>
      <span className="relative block">
        <span className="block font-pub-serif text-xl font-semibold leading-tight sm:text-2xl"><Typewriter text={label} delay={1700 + order * 140} speed={34} caret={false} /></span>
        <span className="mt-1 block text-sm leading-snug text-pub-on-night-dim"><Typewriter text={hint} delay={2000 + order * 140} speed={22} caret={false} /></span>
      </span>
    </motion.button>
  );
}

const STATUS_STYLE: Record<string, string> = {
  pago_por_verificar: "bg-amber-300/15 text-amber-200",
  pago_verificado: "bg-sky-300/15 text-sky-200",
  preparado: "bg-violet-300/15 text-violet-200",
  en_camino: "bg-indigo-300/15 text-indigo-200",
  entregado: "bg-pub-lime/20 text-pub-lime",
  rechazado: "bg-red-400/15 text-red-300",
};

function Back({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="inline-flex min-h-11 items-center gap-2 text-pub-on-night-dim transition hover:text-pub-on-night">
      <ArrowLeft className="size-5" aria-hidden />Volver
    </button>
  );
}

function Skeleton() {
  return (
    <div className="space-y-3" aria-hidden="true">
      {[0, 1, 2].map((i) => <div key={i} className={`h-28 animate-pulse rounded-3xl ${glass}`} style={{ animationDelay: `${i * 120}ms` }} />)}
    </div>
  );
}

/** «Mis datos»: todo lo cargado durante el trámite y acceso a toda su documentación (ver o descargar). */
function Datos({ onBack }: { onBack: () => void }) {
  const reduced = useReducedMotion() ?? false;
  const [data, setData] = useState<MyData | null>(null);
  const [failed, setFailed] = useState(false);
  const [tab, setTab] = useState<DatosTabId>("personales");
  useEffect(() => {
    let alive = true;
    misDatos().then((d) => alive && setData(d)).catch(() => alive && setFailed(true));
    return () => { alive = false; };
  }, []);
  const rise = (i: number) => ({ initial: reduced ? false : { opacity: 0, y: 14 }, animate: { opacity: 1, y: 0 }, transition: { duration: 0.5, delay: 0.05 + i * 0.07, ease: EASE } }) as const;

  return (
    <div className="space-y-6 pb-8">
      <Back onClick={onBack} />
      <h1 className="font-pub-serif text-3xl font-semibold">Mis datos</h1>
      {failed && <p role="alert" className="rounded-2xl bg-red-400/10 px-4 py-3 text-red-300">No pudimos cargar tus datos. Volvé a ingresar.</p>}
      {!data && !failed && <Skeleton />}
      {data && (
        <>
          <div role="tablist" aria-label="Secciones de Mis datos" className="grid grid-cols-2 gap-1.5 rounded-2xl border border-pub-on-night/12 bg-pub-night-2/60 p-1.5 sm:grid-cols-4">
            {DATOS_TABS.map((t) => {
              const active = tab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  id={`datos-tab-${t.id}`}
                  aria-selected={active}
                  aria-controls={`datos-panel-${t.id}`}
                  onClick={() => setTab(t.id)}
                  className={`relative min-h-11 rounded-xl px-2 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-pub-lime ${active ? "text-pub-night" : "text-pub-on-night-dim hover:text-pub-on-night"}`}
                >
                  {active && <motion.span layoutId="datos-tab-pill" aria-hidden="true" className="absolute inset-0 rounded-xl bg-pub-lime" transition={{ type: "spring", stiffness: 500, damping: 38 }} />}
                  <span className="relative">{t.label}</span>
                </button>
              );
            })}
          </div>

          <div role="tabpanel" id={`datos-panel-${tab}`} aria-labelledby={`datos-tab-${tab}`} key={tab} className="space-y-6">
            {tab !== "documentacion" && seccionesDe(tab, data.sections).length === 0 && (
              <p className={`rounded-3xl p-6 text-center text-pub-on-night-dim ${glass}`}>Todavía no hay datos cargados en esta sección.</p>
            )}
            {tab !== "documentacion" && seccionesDe(tab, data.sections).map((sec, i) => (
              <motion.section key={sec.title} {...rise(i)} className={`rounded-3xl ${glass}`}>
                <h2 className="px-5 pt-5 text-xs font-medium tracking-[0.2em] text-pub-lime uppercase">{sec.title}</h2>
                <dl className="divide-y divide-pub-on-night/10 px-5 pb-2">
                  {sec.rows.map(([k, v]) => (
                    <div key={k} className="flex items-baseline justify-between gap-6 py-3.5">
                      <dt className="shrink-0 text-sm text-pub-on-night-dim">{k}</dt>
                      <dd className="text-right font-semibold break-words">{v}</dd>
                    </div>
                  ))}
                </dl>
              </motion.section>
            ))}
            {tab === "documentacion" && (
          <motion.section {...rise(0)} className="space-y-3">
            <h2 className="text-xs font-medium tracking-[0.2em] text-pub-lime uppercase">Mi documentación</h2>
            <ul className="space-y-3">
              {data.docs.map((d) => (
                <li key={d.kind} className={`flex items-center gap-4 rounded-3xl p-4 ${glass}`}>
                  <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-pub-lime/15 text-pub-lime"><FileText className="size-5" strokeWidth={1.75} aria-hidden /></span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold leading-tight">{d.label}</span>
                    <span className="block text-sm text-pub-on-night-dim">{d.hint}</span>
                  </span>
                  <a href={`/paciente/documento/${d.kind}`} target="_blank" rel="noopener" aria-label={`Ver ${d.label} (${d.hint})`} className="grid size-11 place-items-center rounded-full border border-pub-on-night/15 transition hover:border-pub-lime"><ExternalLink className="size-4" aria-hidden /></a>
                  <a href={`/paciente/documento/${d.kind}?descargar=1`} aria-label={`Descargar ${d.label} (${d.hint})`} className="grid size-11 place-items-center rounded-full border border-pub-on-night/15 transition hover:border-pub-lime"><Download className="size-4" aria-hidden /></a>
                </li>
              ))}
            </ul>
          </motion.section>
            )}
          </div>
          <p className="text-sm text-pub-on-night-dim">Si algo no está bien, avisale al equipo: los datos los actualiza la asociación.</p>
        </>
      )}
    </div>
  );
}

function Orders({ onBack }: { onBack: () => void }) {
  const [orders, setOrders] = useState<MyOrder[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    misPedidos().then((o) => alive && setOrders(o)).catch(() => alive && setFailed(true));
    return () => { alive = false; };
  }, []);

  return (
    <div className="space-y-6">
      <Back onClick={onBack} />
      <h1 className="font-pub-serif text-3xl font-semibold">Mis pedidos</h1>
      {failed && <p role="alert" className="rounded-2xl bg-red-400/10 px-4 py-3 text-red-300">No pudimos cargar tus pedidos. Volvé a ingresar.</p>}
      {!orders && !failed && <p className="text-pub-on-night-dim">Cargando…</p>}
      {orders && orders.length === 0 && <p className={`rounded-3xl p-6 text-center text-pub-on-night-dim ${glass}`}>Todavía no hiciste ningún pedido.</p>}
      <ul className="space-y-3">
        {orders?.map((o) => (
          <li key={o.id} className={`space-y-3 rounded-3xl p-5 ${glass}`}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="font-pub-serif text-lg font-semibold">{o.number}</p>
                <p className="text-sm text-pub-on-night-dim">{day(o.submittedAt)}</p>
              </div>
              <span className={`rounded-full px-3 py-1 text-xs font-semibold ${STATUS_STYLE[o.status] ?? "bg-pub-on-night/10"}`}>{STATUS_LABEL[o.status as OrderStatus] ?? o.status}</span>
            </div>
            <ul className="space-y-1 text-sm">
              {o.items.map((i, k) => (
                <li key={k} className="flex justify-between gap-3"><span>{i.name}</span><span className="text-pub-on-night-dim tabular-nums">{formatGrams(i.quantity)}</span></li>
              ))}
            </ul>
            {o.status === "rechazado" && o.rejectReason && <p className="text-sm text-red-300">Motivo: {o.rejectReason}</p>}
            <div className="flex items-center justify-between border-t border-pub-on-night/10 pt-3">
              <span className="text-lg font-semibold tabular-nums">{formatMoney(o.total)}</span>
              <a href={`/paciente/orden/${o.id}`} target="_blank" rel="noopener" className="inline-flex min-h-10 items-center gap-2 rounded-full border border-pub-on-night/15 px-4 text-sm transition hover:border-pub-lime"><FileText className="size-4" aria-hidden />Ver orden</a>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** «Ajustes» del paciente: por ahora, su membresía (ver la actual y cambiarla). */
function Ajustes({ me, onBack }: { me: PatientView; onBack: () => void }) {
  const router = useRouter();
  const [plans, setPlans] = useState<PatientPlan[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [cambiando, setCambiando] = useState(false);
  useEffect(() => {
    let alive = true;
    planesPaciente().then((p) => alive && setPlans(p)).catch(() => alive && setFailed(true));
    return () => { alive = false; };
  }, []);
  if (cambiando) return <MembershipOnboarding me={me} modo="cambio" onCancel={() => setCambiando(false)} onDone={() => { setCambiando(false); router.refresh(); }} />;
  const actual = plans?.find((p) => p.slug === me.membershipSlug) ?? null;
  return (
    <div className="space-y-6 pb-8">
      <Back onClick={onBack} />
      <h1 className="font-pub-serif text-3xl font-semibold">Ajustes</h1>
      {failed && <p role="alert" className="rounded-2xl bg-red-400/10 px-4 py-3 text-red-300">No pudimos cargar tu membresía. Volvé a ingresar.</p>}
      {!plans && !failed && <Skeleton />}
      {plans && (
        <section className={`space-y-4 rounded-3xl p-5 ${glass}`}>
          <h2 className="text-xs font-medium tracking-[0.2em] text-pub-lime uppercase">Mi membresía</h2>
          {actual ? (
            <>
              <p className="font-pub-serif text-2xl font-semibold">{actual.nombre}</p>
              <p className="text-pub-on-night-dim">Tu dispensa mensual: <b className="text-pub-on-night">{formatGrams(actual.gramos)}</b> · Cuota: <b className="text-pub-on-night">{formatMoney(actual.cuota ?? 0)}</b> por mes</p>
            </>
          ) : (
            <p className="text-pub-on-night-dim">Todavía no tenés una membresía elegida.</p>
          )}
          <button type="button" onClick={() => setCambiando(true)} className="inline-flex min-h-12 w-full items-center justify-center rounded-full bg-pub-lime px-6 text-base font-semibold text-pub-night transition hover:brightness-95 active:scale-[.97]">{actual ? "Cambiar mi membresía" : "Elegir mi membresía"}</button>
        </section>
      )}
    </div>
  );
}

/** Inicio del paciente: cuatro botones simétricos (Dispensarme, Mis pedidos, Mis datos, Ajustes) y Salir. */
export function PatientApp({ me }: { me: PatientView }) {
  const router = useRouter();
  const reduced = useReducedMotion() ?? false;
  const [view, setView] = useState<View>("inicio");
  // Primera vez sin membresía: se elige antes de entrar al inicio. Al confirmar se refresca la página con la membresía ya guardada.
  const [elegida, setElegida] = useState(false);
  // Dirección de la transición: entrar a una sección empuja hacia la izquierda; volver al inicio, hacia la derecha.
  const [dir, setDir] = useState(1);
  const go = (v: View) => {
    setDir(v === "inicio" ? -1 : 1);
    setView(v);
  };

  const exit = async () => {
    await salir();
    router.refresh();
  };

  let body: React.ReactNode;
  if (me.needsMembership && !elegida) body = <MembershipOnboarding me={me} onDone={() => { setElegida(true); router.refresh(); }} />;
  else if (view === "dispensa") body = <DispenseChat me={me} onExit={() => go("inicio")} />;
  else if (view === "pedidos") body = <Orders onBack={() => go("inicio")} />;
  else if (view === "datos") body = <Datos onBack={() => go("inicio")} />;
  else if (view === "ajustes") body = <Ajustes me={me} onBack={() => go("inicio")} />;
  else {
    body = (
      <div className="m-auto w-full space-y-8">
        <div className="space-y-3 text-center">
          <motion.div className="flex justify-center" initial={reduced ? false : { opacity: 0, scale: 0.94 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 1.1, ease: EASE }}><BrandHead size={120} /></motion.div>
          <p className="text-xs font-medium tracking-[0.28em] text-pub-lime uppercase"><Typewriter text="Portal de Socio" delay={500} speed={45} /></p>
          <h1 className="font-pub-serif text-3xl font-semibold tracking-tight sm:text-4xl"><Typewriter text={`Hola, ${me.firstName}`} delay={1100} speed={55} /></h1>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:gap-4">
          <MenuTile order={0} accent icon={ShoppingBag} label="Dispensarme" hint="Armá tu pedido" onClick={() => go("dispensa")} />
          <MenuTile order={1} icon={ReceiptText} label="Mis pedidos" hint="Seguí tus pedidos" onClick={() => go("pedidos")} />
          <MenuTile order={2} icon={IdCard} label="Mis datos" hint="Tu información" onClick={() => go("datos")} />
          <MenuTile order={3} icon={Settings} label="Ajustes" hint="Tu membresía" onClick={() => go("ajustes")} />
        </div>
        <button type="button" onClick={exit} className="mx-auto flex min-h-11 items-center gap-2 text-pub-on-night-dim transition hover:text-pub-on-night"><LogOut className="size-4" aria-hidden />Salir</button>
      </div>
    );
  }

  return (
    <div className="relative flex flex-1 flex-col">
      <PortalBackdrop />
      <div className="relative z-10 flex flex-1 flex-col">
        <AnimatePresence mode="wait" custom={dir}>
          <motion.div
            key={me.needsMembership && !elegida ? "membresia" : view}
            custom={dir}
            className="flex flex-1 flex-col"
            variants={{
              enter: (d: number) => ({ opacity: 0, x: reduced ? 0 : d * 36 }),
              center: { opacity: 1, x: 0, transition: { duration: reduced ? 0 : 0.45, ease: EASE } },
              exit: (d: number) => ({ opacity: 0, x: reduced ? 0 : d * -28, transition: { duration: reduced ? 0 : 0.22, ease: "easeIn" } }),
            }}
            initial="enter"
            animate="center"
            exit="exit"
          >
            {body}
          </motion.div>
        </AnimatePresence>
      </div>
    </div>
  );
}
