"use client";

import { StrainRadar } from "@/components/ui/strain-radar";
import { useEffect, useMemo, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { AnimatePresence, LayoutGroup, motion, useReducedMotion } from "motion/react";
import { Leaf, Search, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { collectEffects, filterStrains, formatPct, STRAIN_TYPES, TYPE_LABEL, type Strain, type StrainType } from "@/lib/catalogo/strain";

const focus = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pub-lime";
const ease = [0.22, 1, 0.36, 1] as const;

const TYPE_TONE: Record<StrainType, string> = {
  indica: "from-violet-900/60 to-pub-night text-violet-200",
  sativa: "from-amber-700/50 to-pub-night text-amber-100",
  hibrida: "from-emerald-800/60 to-pub-night text-pub-lime",
};

function Meter({ label, value, max }: { label: string; value: number | null; max?: number | null }) {
  if (value == null) return null;
  const hi = max != null && max > value ? max : null;
  // Rango: la barra pinta solo el tramo entre el mínimo y el máximo; valor exacto: desde cero.
  const left = hi != null ? (value / 30) * 100 : 0;
  const width = ((hi ?? value) / 30) * 100 - left;
  return (
    <div>
      <div className="flex justify-between text-xs">
        <span className="text-pub-on-night-dim">{label}</span>
        <span className="font-semibold tabular-nums text-pub-on-night">{formatPct(value, hi)}</span>
      </div>
      <div className="relative mt-1 h-1.5 overflow-hidden rounded-full bg-pub-night">
        <motion.div
          className="absolute inset-y-0 rounded-full bg-pub-lime"
          style={{ left: `${Math.min(100, left)}%` }}
          initial={{ width: 0 }}
          animate={{ width: `${Math.max(2, Math.min(100 - left, width))}%` }}
          transition={{ duration: 0.7, ease }}
        />
      </div>
    </div>
  );
}

function Photo({ s, sizes, className, src = s.image_url }: { s: Strain; sizes: string; className?: string; src?: string | null }) {
  return (
    <div className={cn("relative overflow-hidden bg-gradient-to-br", TYPE_TONE[s.type], className)}>
      {src ? (
        <Image src={src} alt={s.name} fill sizes={sizes} className="object-cover" />
      ) : (
        <Leaf className="absolute left-1/2 top-1/2 size-14 -translate-x-1/2 -translate-y-1/2 opacity-40" strokeWidth={1.25} aria-hidden="true" />
      )}
    </div>
  );
}

function TypeBadge({ type }: { type: StrainType }) {
  return (
    <span className="rounded-full border border-pub-lime/40 bg-pub-night/80 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-pub-lime backdrop-blur">
      {TYPE_LABEL[type]}
    </span>
  );
}

function Chip({ children, active }: { children: React.ReactNode; active?: boolean }) {
  return (
    <span className={cn("rounded-full border px-2.5 py-0.5 text-xs", active ? "border-pub-lime bg-pub-lime text-pub-night" : "border-pub-line-dark text-pub-on-night-dim")}>
      {children}
    </span>
  );
}

function Detail({ s, onClose }: { s: Strain; onClose: () => void }) {
  const reduced = useReducedMotion();
  const [shot, setShot] = useState(0);
  const photos = s.images?.length ? s.images : s.image_url ? [s.image_url] : [];
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      document.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  const block = (title: string, items: string[]) =>
    items.length > 0 && (
      <div>
        <h3 className="text-xs font-semibold uppercase tracking-wide text-pub-lime">{title}</h3>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {items.map((i) => (
            <Chip key={i}>{i}</Chip>
          ))}
        </div>
      </div>
    );

  return (
    <motion.div
      className="fixed inset-0 z-[90] flex items-end justify-center p-0 sm:items-center sm:p-4"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.2 }}
      onClick={onClose}
    >
      <div className="absolute inset-0 bg-pub-night/80 backdrop-blur-md" aria-hidden="true" />
      <motion.div
        role="dialog"
        aria-modal="true"
        aria-label={s.name}
        onClick={(e) => e.stopPropagation()}
        initial={reduced ? { opacity: 0 } : { opacity: 0, y: 40, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={reduced ? { opacity: 0 } : { opacity: 0, y: 24, scale: 0.98 }}
        transition={{ duration: 0.35, ease }}
        className="relative z-10 grid max-h-[92dvh] w-full max-w-4xl overflow-y-auto rounded-t-3xl border border-pub-line-dark bg-gradient-to-br from-pub-night to-pub-night-2 shadow-2xl shadow-black/50 sm:rounded-3xl md:grid-cols-[1fr_1.15fr]"
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Cerrar"
          className={`absolute right-3 top-3 z-20 rounded-full bg-pub-night/80 p-2 text-pub-on-night backdrop-blur hover:text-pub-lime ${focus}`}
        >
          <X className="size-5" />
        </button>
        <div className="relative h-64 md:h-full md:min-h-[28rem]">
          <Photo s={s} src={photos[shot] ?? null} sizes="(min-width: 768px) 420px, 100vw" className="absolute inset-0" />
          {photos.length > 1 && (
            <div className="absolute inset-x-0 bottom-3 z-10 flex justify-center gap-2" role="group" aria-label="Fotos">
              {photos.map((u, i) => (
                <button
                  key={u}
                  type="button"
                  onClick={() => setShot(i)}
                  aria-label={`Ver foto ${i + 1}`}
                  aria-current={i === shot}
                  className={`relative size-12 overflow-hidden rounded-lg border-2 shadow-lg transition ${i === shot ? "border-pub-lime" : "border-white/40 opacity-80 hover:opacity-100"} ${focus}`}
                >
                  <Image src={u} alt="" fill sizes="48px" className="object-cover" />
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="space-y-5 p-6 sm:p-8">
          <div className="max-md:text-center">
            <TypeBadge type={s.type} />
            {s.unavailable && <p className="mt-2 text-sm font-semibold text-pub-lime">No disponible temporalmente</p>}
            <h2 className="mt-3 font-pub-serif text-3xl font-semibold leading-tight text-pub-on-night">{s.name}</h2>
            {s.lineage && <p className="mt-1 text-sm text-pub-on-night-dim">{s.lineage}</p>}
          </div>
          {(s.thc_pct != null || s.cbd_pct != null) && (
            <div className="grid gap-3 sm:grid-cols-2">
              <Meter label="THC" value={s.thc_pct} max={s.thc_pct_max} />
              <Meter label="CBD" value={s.cbd_pct} max={s.cbd_pct_max} />
            </div>
          )}
          {s.profile && <StrainRadar value={s.profile} tone="dark" className="mx-auto w-full max-w-[380px]" />}
          {s.description && <p className="leading-relaxed text-pub-on-night-dim">{s.description}</p>}
          {block("Efectos", s.effects)}
          {block("Usos orientativos", s.uses)}
          {block("Sabores y aromas", s.flavors)}
          <p className="rounded-xl border border-pub-line-dark p-3 text-xs leading-relaxed text-pub-on-night-dim">
            Información orientativa: no reemplaza la indicación de tu médico. La dispensa se realiza únicamente a socios habilitados.
          </p>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Link href="/asociarme" className={`inline-flex min-h-11 flex-1 items-center justify-center rounded-md bg-pub-lime px-5 text-sm font-semibold text-pub-night hover:brightness-95 ${focus}`}>
              Quiero asociarme
            </Link>
            <Link href="/turnos" className={`inline-flex min-h-11 flex-1 items-center justify-center rounded-md border border-pub-line-dark px-5 text-sm font-semibold text-pub-on-night hover:border-pub-lime ${focus}`}>
              Reservar consulta
            </Link>
          </div>
        </div>
      </motion.div>
    </motion.div>
  );
}

export function CatalogView({ strains }: { strains: Strain[] }) {
  const [q, setQ] = useState("");
  const [type, setType] = useState<StrainType | "">("");
  const [effects, setEffects] = useState<string[]>([]);
  const [openSlug, setOpenSlug] = useState<string | null>(null);
  const reduced = useReducedMotion();

  const allEffects = useMemo(() => collectEffects(strains), [strains]);
  const list = useMemo(() => filterStrains(strains, { q, type, effects }), [strains, q, type, effects]);
  const open = strains.find((s) => s.slug === openSlug) ?? null;
  const filtering = Boolean(q || type || effects.length);

  const pill = (active: boolean) =>
    cn(
      "rounded-full border px-4 py-1.5 text-sm font-medium transition-colors",
      focus,
      active ? "border-pub-lime bg-pub-lime text-pub-night" : "border-pub-line-dark text-pub-on-night-dim hover:border-pub-lime/60 hover:text-pub-on-night",
    );

  return (
    <div className="mx-auto max-w-6xl px-4 pb-20 sm:px-6">
      <div className="space-y-4 rounded-2xl border border-pub-line-dark bg-pub-night-2/60 p-4 sm:p-5">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-pub-on-night-dim" aria-hidden="true" />
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Buscar por nombre, efecto o sabor…"
            aria-label="Buscar genéticas"
            className={`w-full rounded-lg border border-pub-line-dark bg-pub-night py-2.5 pl-10 pr-3 text-base text-pub-on-night placeholder:text-pub-on-night-dim/70 max-md:text-center ${focus}`}
          />
        </div>
        <div className="flex flex-wrap justify-center gap-2 md:justify-start" role="group" aria-label="Tipo">
          <button type="button" onClick={() => setType("")} aria-pressed={type === ""} className={pill(type === "")}>Todas</button>
          {STRAIN_TYPES.map((t) => (
            <button key={t} type="button" onClick={() => setType(type === t ? "" : t)} aria-pressed={type === t} className={pill(type === t)}>
              {TYPE_LABEL[t]}
            </button>
          ))}
        </div>
        {allEffects.length > 0 && (
          <div className="flex flex-wrap justify-center gap-2 md:justify-start" role="group" aria-label="Efectos">
            {allEffects.map((e) => {
              const on = effects.includes(e);
              return (
                <button key={e} type="button" aria-pressed={on} onClick={() => setEffects(on ? effects.filter((x) => x !== e) : [...effects, e])} className={cn(pill(on), "px-3 py-1 text-xs")}>
                  {e}
                </button>
              );
            })}
          </div>
        )}
        <div className="flex items-center justify-between text-sm text-pub-on-night-dim" aria-live="polite">
          <span>{list.length} {list.length === 1 ? "genética" : "genéticas"}</span>
          {filtering && (
            <button type="button" onClick={() => { setQ(""); setType(""); setEffects([]); }} className={`underline-offset-4 hover:text-pub-lime hover:underline ${focus}`}>
              Limpiar filtros
            </button>
          )}
        </div>
      </div>

      <LayoutGroup>
        <motion.ul layout className="mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          <AnimatePresence mode="popLayout">
            {list.map((s, i) => (
              <motion.li
                key={s.id}
                layout={!reduced}
                initial={reduced ? false : { opacity: 0, y: 18 }}
                animate={{ opacity: 1, y: 0 }}
                exit={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.95 }}
                transition={{ duration: 0.4, ease, delay: Math.min(i, 8) * 0.04 }}
              >
                <button
                  type="button"
                  onClick={() => setOpenSlug(s.slug)}
                  className={`group flex h-full w-full flex-col overflow-hidden rounded-2xl border border-pub-line-dark bg-gradient-to-br from-pub-night-2 to-pub-night text-left shadow-lg shadow-black/20 transition duration-300 hover:-translate-y-1 hover:border-pub-lime/60 ${focus}`}
                >
                  <div className="relative">
                    <Photo s={s} sizes="(min-width: 1024px) 380px, (min-width: 640px) 50vw, 100vw" className="aspect-[4/3] transition-transform duration-500 group-hover:scale-[1.03]" />
                    <div className="absolute left-3 top-3"><TypeBadge type={s.type} /></div>
                    {s.unavailable && <span className="absolute right-3 top-3 rounded-full bg-pub-night/85 px-2.5 py-1 text-xs font-semibold text-pub-on-night">No disponible temporalmente</span>}
                  </div>
                  <div className="flex flex-1 flex-col gap-3 p-5 max-sm:items-center max-sm:text-center">
                    <div>
                      <h2 className="text-xl font-semibold text-pub-on-night">{s.name}</h2>
                      {s.lineage && <p className="mt-0.5 text-sm text-pub-on-night-dim">{s.lineage}</p>}
                    </div>
                    {(s.thc_pct != null || s.cbd_pct != null) && (
                      <div className="grid w-full grid-cols-2 gap-3">
                        <Meter label="THC" value={s.thc_pct} max={s.thc_pct_max} />
                        <Meter label="CBD" value={s.cbd_pct} max={s.cbd_pct_max} />
                      </div>
                    )}
                    {s.effects.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 max-sm:justify-center">
                        {s.effects.slice(0, 3).map((e) => (
                          <Chip key={e} active={effects.includes(e)}>{e}</Chip>
                        ))}
                      </div>
                    )}
                    <span className="mt-auto pt-1 text-sm font-semibold text-pub-lime group-hover:underline">Ver detalle →</span>
                  </div>
                </button>
              </motion.li>
            ))}
          </AnimatePresence>
        </motion.ul>
      </LayoutGroup>

      {list.length === 0 && (
        <div className="mt-10 text-center">
          <Leaf className="mx-auto size-8 text-pub-on-night-dim" strokeWidth={1.5} aria-hidden="true" />
          <p className="mt-3 text-pub-on-night">No encontramos genéticas con esos filtros.</p>
          <button type="button" onClick={() => { setQ(""); setType(""); setEffects([]); }} className={`mt-2 text-sm font-semibold text-pub-lime underline-offset-4 hover:underline ${focus}`}>
            Ver todas
          </button>
        </div>
      )}

      <AnimatePresence>{open && <Detail key={open.id} s={open} onClose={() => setOpenSlug(null)} />}</AnimatePresence>
    </div>
  );
}
