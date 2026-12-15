"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { motion, useReducedMotion } from "motion/react";
import { ArrowLeft, ArrowUpRight, FileText, IdCard, LogOut, ReceiptText, ShoppingBag } from "lucide-react";
import { salir } from "@/app/paciente/actions";
import { misPedidos, type MyOrder } from "@/app/paciente/pedido-actions";
import { formatGrams, formatMoney, STATUS_LABEL, type OrderStatus } from "@/lib/paciente/orders";
import { BrandHead } from "./brand-head";
import { DispenseChat } from "./dispense-chat";
import { PortalBackdrop } from "./portal-backdrop";

export type PatientView = { firstName: string; lastName: string; dni: string; legajo: string | null; phone: string | null; email: string | null; reprocannVence: string | null };

const LIME = "var(--color-pub-lime)";
const mix = (c: string, p: number) => `color-mix(in oklab, ${c} ${p}%, transparent)`;
const EASE = [0.22, 1, 0.36, 1] as const;

const fmt = (iso: string | null) => (iso && /^\d{4}-\d{2}-\d{2}/.test(iso) ? iso.slice(0, 10).split("-").reverse().join("/") : null);
const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("es-AR", { day: "2-digit", month: "short", year: "numeric", timeZone: "America/Argentina/Buenos_Aires" }) : "");

const glass = "border border-pub-on-night/12 bg-pub-night-2/50 backdrop-blur-xl backdrop-saturate-150 shadow-[inset_0_1px_0_0_color-mix(in_oklab,var(--color-pub-on-night)_14%,transparent),0_24px_60px_-30px_rgb(0_0_0/.7)]";

/** Botón del menú: los cuatro comparten tamaño y estilo. Vidrio fino, ícono en recuadro lima, resplandor suave al pasar. */
function MenuTile({ icon: Icon, label, hint, onClick, order, accent = false }: { icon: typeof IdCard; label: string; hint: string; onClick: () => void; order: number; accent?: boolean }) {
  const reduced = useReducedMotion() ?? false;
  return (
    <motion.button
      type="button"
      onClick={onClick}
      initial={reduced ? false : { opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.55, delay: 0.12 + order * 0.07, ease: EASE }}
      className={`group relative flex aspect-[4/3] w-full flex-col justify-between overflow-hidden rounded-[26px] p-5 text-left transition-[transform,border-color] duration-300 hover:border-pub-lime/50 active:scale-[.98] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pub-lime sm:p-6 ${glass}`}
    >
      {/* Resplandor que se enciende al pasar el mouse. */}
      <span aria-hidden="true" className="absolute inset-0 opacity-0 blur-2xl transition-opacity duration-500 group-hover:opacity-100 group-focus-visible:opacity-100" style={{ background: `radial-gradient(70% 70% at 20% 0%, ${mix(LIME, accent ? 34 : 24)}, transparent 70%)` }} />
      {accent && <span aria-hidden="true" className="absolute inset-0 opacity-70" style={{ background: `radial-gradient(70% 70% at 20% 0%, ${mix(LIME, 14)}, transparent 70%)` }} />}
      <span className="relative flex items-start justify-between">
        <span className="grid size-12 place-items-center rounded-2xl text-pub-night" style={{ background: `linear-gradient(135deg, ${LIME}, ${mix(LIME, 60)})`, boxShadow: `0 10px 24px -10px ${mix(LIME, 60)}` }}>
          <Icon className="size-6" strokeWidth={1.75} aria-hidden />
        </span>
        <ArrowUpRight className="size-5 text-pub-on-night-dim transition-[transform,color] duration-300 group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-pub-lime" aria-hidden />
      </span>
      <span className="relative block">
        <span className="block font-pub-serif text-xl font-semibold leading-tight sm:text-2xl">{label}</span>
        <span className="mt-1 block text-sm leading-snug text-pub-on-night-dim">{hint}</span>
      </span>
    </motion.button>
  );
}

const STATUS_STYLE: Record<string, string> = {
  pago_por_verificar: "bg-amber-300/15 text-amber-200",
  pago_verificado: "bg-sky-300/15 text-sky-200",
  preparado: "bg-violet-300/15 text-violet-200",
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

/** Inicio del paciente: cuatro botones simétricos (Dispensarme, Mis pedidos, Mis datos, Salir). */
export function PatientApp({ me }: { me: PatientView }) {
  const router = useRouter();
  const reduced = useReducedMotion() ?? false;
  const [view, setView] = useState<"inicio" | "dispensa" | "datos" | "pedidos">("inicio");

  const exit = async () => {
    await salir();
    router.refresh();
  };

  let body: React.ReactNode;
  if (view === "dispensa") body = <DispenseChat me={me} onExit={() => setView("inicio")} />;
  else if (view === "pedidos") body = <Orders onBack={() => setView("inicio")} />;
  else if (view === "datos") {
    const rows: [string, string | null][] = [
      ["Nombre", `${me.firstName} ${me.lastName}`],
      ["DNI", me.dni],
      ["N° de legajo", me.legajo],
      ["Teléfono", me.phone],
      ["Email", me.email],
      ["REPROCANN vigente hasta", fmt(me.reprocannVence)],
    ];
    body = (
      <div className="space-y-6">
        <Back onClick={() => setView("inicio")} />
        <h1 className="font-pub-serif text-3xl font-semibold">Mis datos</h1>
        <dl className={`divide-y divide-pub-on-night/10 rounded-3xl ${glass}`}>
          {rows.map(([k, v]) => (
            <div key={k} className="flex items-baseline justify-between gap-4 px-5 py-4">
              <dt className="text-sm text-pub-on-night-dim">{k}</dt>
              <dd className="text-right text-lg font-semibold">{v || "—"}</dd>
            </div>
          ))}
        </dl>
        <p className="text-sm text-pub-on-night-dim">Si algo no está bien, avisale al equipo: los datos los actualiza la asociación.</p>
      </div>
    );
  } else {
    body = (
      <div className="m-auto w-full space-y-8">
        <motion.div className="space-y-3 text-center" initial={reduced ? false : { opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6, ease: EASE }}>
          <div className="flex justify-center"><BrandHead size={120} /></div>
          <p className="text-xs font-medium tracking-[0.28em] text-pub-lime uppercase">Portal de Socio</p>
          <h1 className="font-pub-serif text-3xl font-semibold tracking-tight sm:text-4xl">Hola, {me.firstName}</h1>
        </motion.div>
        <div className="grid grid-cols-2 gap-3 sm:gap-4">
          <MenuTile order={0} accent icon={ShoppingBag} label="Dispensarme" hint="Armá tu pedido" onClick={() => setView("dispensa")} />
          <MenuTile order={1} icon={ReceiptText} label="Mis pedidos" hint="Seguí tus pedidos" onClick={() => setView("pedidos")} />
          <MenuTile order={2} icon={IdCard} label="Mis datos" hint="Tu información" onClick={() => setView("datos")} />
          <MenuTile order={3} icon={LogOut} label="Salir" hint="Cerrar la sesión" onClick={exit} />
        </div>
      </div>
    );
  }

  return (
    <div className="relative flex flex-1 flex-col">
      <PortalBackdrop />
      <div className="relative z-10 flex flex-1 flex-col">{body}</div>
    </div>
  );
}
