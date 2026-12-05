"use client";

import { ArrowRight, Plus } from "lucide-react";
import { parseHighlight, plain } from "@/lib/site-copy/copy";
import type { FaqItem } from "@/lib/site-copy/schema";
import { cn } from "@/lib/utils";

// Vistas previas de cada grupo de textos, con el lenguaje visual del sitio (fondo verde noche,
// lima, tipografías de display). Los tamaños son fijos (no dependen del ancho de la pantalla) para
// que la vista previa sea predecible. El campo que se está editando se resalta con un marco lima.

type V = Record<string, string>;
type Ctx = { v: V; focus: string | null; mobile: boolean; brandName: string };

const DISPLAY = "font-[family-name:var(--font-oswald)] uppercase";
const SANS = "font-pub-serif";

/** Texto con tramos resaltados (*así*). */
function Hl({ text }: { text: string }) {
  return (
    <>
      {parseHighlight(text).map((p, i) => (p.hl ? <span key={i} className="text-pub-lime">{p.text}</span> : <span key={i}>{p.text}</span>))}
    </>
  );
}

/** Envuelve un texto: si es el campo enfocado lleva un marco lima y se centra en la vista. */
function T({ k, ctx, className, as: As = "span", children }: { k: string; ctx: Ctx; className?: string; as?: "span" | "p" | "div" | "h3"; children?: React.ReactNode }) {
  const on = ctx.focus === k;
  return (
    <As
      data-pv={k}
      className={cn("rounded-[3px] transition-[outline-color,background-color] duration-200", on && "bg-pub-lime/10 outline-2 outline-offset-2 outline-pub-lime", As === "span" && "inline-block max-w-full", className)}
    >
      {children ?? <Hl text={ctx.v[k] ?? ""} />}
    </As>
  );
}

const Badge = ({ k, ctx }: { k: string; ctx: Ctx }) => (
  <T k={k} ctx={ctx} className="h-[20px] items-center rounded-[3px] bg-pub-lime px-2 font-mono text-[9px] uppercase tracking-[.14em] text-pub-night !inline-flex" />
);

const Btn = ({ k, ctx, outline = false }: { k: string; ctx: Ctx; outline?: boolean }) => (
  <T k={k} ctx={ctx} className={cn("!inline-flex items-center gap-2 rounded-lg px-4 py-2.5 text-[13px] font-bold", outline ? "border-2 border-pub-lime/70 text-pub-lime" : "bg-pub-lime text-pub-night")}>
    {ctx.v[k]} <ArrowRight className="size-3.5" aria-hidden />
  </T>
);

function Frame({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn("overflow-hidden rounded-xl bg-pub-night font-pub-sans text-pub-on-night", className)}>{children}</div>;
}

/* ───────────────────────── Grupos ───────────────────────── */

function Hero({ ctx }: { ctx: Ctx }) {
  const { mobile } = ctx;
  return (
    <Frame className="relative p-5 pb-14">
      <div className={cn("grid gap-5", !mobile && "grid-cols-[1.15fr_1fr] items-center")}>
        <div className={cn(mobile && "text-center")}>
          <Badge k="hero.badge" ctx={ctx} />
          <T as="p" k="hero.headline" ctx={ctx} className={`${SANS} mt-3 block text-[26px] font-bold leading-[1] tracking-[-.03em]`} />
          <T as="p" k="hero.subheadline" ctx={ctx} className={cn(`${SANS} mt-1 block text-[26px] font-semibold leading-[1] tracking-[-.03em] text-pub-on-night/80`, mobile && "hidden")} />
          <div className={cn("mt-4 flex flex-wrap gap-2", mobile && "justify-center")}>
            <Btn k="hero.cta_primary" ctx={ctx} />
            <T k="hero.cta_secondary" ctx={ctx} className="!inline-flex rounded-lg border-2 border-white/60 bg-white/10 px-4 py-2.5 text-[13px] font-bold" />
          </div>
        </div>
        <div className="rounded-2xl border border-pub-lime/40 bg-pub-night-2/80 p-4">
          <div className="flex items-center gap-2">
            <span className="size-2 rounded-full bg-pub-lime" aria-hidden />
            <T k="hero.card_title" ctx={ctx} className={`${SANS} text-[18px] font-bold leading-none tracking-[-.02em]`} />
          </div>
          <T as="p" k="hero.card_question" ctx={ctx} className="mt-1.5 block text-[12px] text-pub-on-night-dim" />
          <div className="mt-3 space-y-2">
            <T as="div" k="hero.card_yes" ctx={ctx} className="flex items-center justify-between rounded-lg bg-pub-lime px-3 py-2 text-[13px] font-bold text-pub-night" />
            <T as="div" k="hero.card_no" ctx={ctx} className="flex items-center justify-between rounded-lg border-2 border-pub-lime/70 px-3 py-2 text-[13px] font-bold text-pub-lime" />
          </div>
        </div>
      </div>
      <T as="div" k="hero.brand" ctx={ctx} className={`${DISPLAY} mt-7 block text-center text-[44px] font-semibold leading-[.85] text-pub-lime`} />
    </Frame>
  );
}

function Quote({ ctx }: { ctx: Ctx }) {
  return (
    <Frame className="p-6">
      <T as="div" k="quote.label" ctx={ctx} className={`${SANS} mb-4 block rounded-full border border-pub-lime/70 px-4 py-1 text-[14px] font-semibold`} />
      <T as="p" k="quote.text" ctx={ctx} className={cn(`${SANS} block font-bold leading-[1.02] tracking-[-.035em]`, ctx.mobile ? "text-[22px]" : "text-[30px]")} />
    </Frame>
  );
}

function Club({ ctx }: { ctx: Ctx }) {
  const { mobile } = ctx;
  return (
    <Frame className="space-y-5 p-5">
      <div>
        <T as="h3" k="club.title" ctx={ctx} className={`${DISPLAY} block text-[22px] font-semibold text-pub-lime`} />
        <T as="p" k="club.body" ctx={ctx} className="mt-2 block text-[13px] leading-relaxed text-pub-on-night/90" />
        <T as="p" k="club.note" ctx={ctx} className="mt-2 block text-[13px] text-pub-on-night-dim" />
      </div>
      <div className="rounded-lg bg-pub-night-2 p-4">
        <Badge k="hero.badge" ctx={ctx} />
        <T as="p" k="club.big" ctx={ctx} className={`${SANS} mt-3 block text-[24px] font-bold leading-[1] tracking-[-.03em]`} />
      </div>
      <ul className={cn("grid gap-3", !mobile && "grid-cols-3")}>
        {[1, 2, 3].map((n) => (
          <li key={n} className="border-t-2 border-pub-lime pt-2">
            <T k={`club.trust${n}_kicker`} ctx={ctx} className="font-mono text-[9px] uppercase tracking-[.14em] text-pub-lime" />
            <T as="h3" k={`club.trust${n}_title`} ctx={ctx} className={`${DISPLAY} mt-1 block text-[17px] font-semibold leading-none`} />
            <T as="p" k={`club.trust${n}_text`} ctx={ctx} className="mt-1 block text-[11.5px] leading-snug text-pub-on-night/80" />
          </li>
        ))}
      </ul>
    </Frame>
  );
}

function Steps({ ctx }: { ctx: Ctx }) {
  return (
    <Frame className="p-5">
      <Badge k="steps.badge" ctx={ctx} />
      <T as="h3" k="steps.title" ctx={ctx} className={`${SANS} mt-3 block text-[30px] font-bold leading-[.95] tracking-[-.04em]`} />
      <div className="mt-4 h-[2px] bg-pub-lime" aria-hidden />
      <ol className={cn("mt-3 grid gap-4", ctx.mobile ? "grid-cols-2" : "grid-cols-4")}>
        {[1, 2, 3, 4].map((n) => (
          <li key={n}>
            <span aria-hidden className={`${DISPLAY} block text-[34px] font-semibold leading-[.8] text-pub-lime`}>0{n}</span>
            <T as="h3" k={`steps.s${n}_title`} ctx={ctx} className={`${DISPLAY} mt-2 block text-[15px] font-semibold leading-none`} />
            <T as="p" k={`steps.s${n}_text`} ctx={ctx} className="mt-1 block text-[11px] leading-snug text-pub-on-night/80" />
          </li>
        ))}
      </ol>
    </Frame>
  );
}

function Paths({ ctx }: { ctx: Ctx }) {
  return (
    <Frame className="p-5">
      <div className="flex items-end justify-between gap-4">
        <T as="h3" k="paths.title" ctx={ctx} className={`${SANS} block text-[26px] font-bold leading-[.95] tracking-[-.04em]`} />
        <T as="p" k="paths.subtitle" ctx={ctx} className={cn("block max-w-[16ch] text-[11px] leading-tight text-pub-on-night-dim", ctx.mobile && "hidden")} />
      </div>
      <div className={cn("mt-4 grid gap-2", ctx.mobile ? "grid-cols-1" : "grid-cols-2")}>
        {[1, 2, 3, 4].map((n) => (
          <div key={n} className="rounded-lg border border-pub-line-dark bg-pub-night-2 p-3">
            <span className={`${DISPLAY} text-[10px] tracking-[.12em] opacity-80`}>0{n}</span>
            <T as="h3" k={`paths.p${n}_title`} ctx={ctx} className={`${SANS} mt-1 block text-[17px] font-bold leading-[1] tracking-[-.03em]`} />
            <p className="mt-1.5 flex flex-wrap items-center gap-x-2 text-[11px] font-medium">
              <T k={`paths.p${n}_tag1`} ctx={ctx} />
              <span aria-hidden className="h-3 w-px bg-white/60" />
              <T k={`paths.p${n}_tag2`} ctx={ctx} />
            </p>
            <T as="p" k={`paths.p${n}_body`} ctx={ctx} className="mt-1.5 block text-[11px] leading-snug text-white/85" />
            <T k={`paths.p${n}_cta`} ctx={ctx} className="mt-2 !inline-flex rounded-md bg-pub-lime px-3 py-1.5 text-[11px] font-bold text-pub-night" />
          </div>
        ))}
      </div>
    </Frame>
  );
}

function Alcance({ ctx }: { ctx: Ctx }) {
  return (
    <Frame className="p-5">
      <T as="h3" k="alcance.title" ctx={ctx} className={`${SANS} block text-[28px] font-bold leading-[.98] tracking-[-.04em]`} />
      <dl className={cn("mt-5 grid gap-4", ctx.mobile ? "grid-cols-1" : "grid-cols-2")}>
        {[1, 2, 3, 4].map((n) => (
          <div key={n} className="border-t-2 border-pub-lime pt-2">
            <span aria-hidden className={`${DISPLAY} block text-[34px] font-semibold leading-[.8] text-pub-lime`}>0{n}</span>
            <T as="div" k={`alcance.a${n}_title`} ctx={ctx} className={`${DISPLAY} mt-2 block text-[17px] font-semibold leading-none`} />
            <T as="p" k={`alcance.a${n}_text`} ctx={ctx} className="mt-1 block text-[11.5px] leading-snug text-pub-on-night/80" />
          </div>
        ))}
      </dl>
    </Frame>
  );
}

function Outro({ ctx }: { ctx: Ctx }) {
  return (
    <Frame className="flex flex-col items-center px-5 py-10 text-center">
      <T as="h3" k="outro.title" ctx={ctx} className={`${DISPLAY} block text-[56px] font-semibold leading-[.85]`} />
      <T as="p" k="outro.subtitle" ctx={ctx} className={`${SANS} mt-3 block text-[15px] font-medium`} />
      <T k="outro.button" ctx={ctx} className="mt-5 !inline-flex rounded-sm bg-pub-lime px-5 py-2.5 text-[13px] font-semibold text-pub-night" />
    </Frame>
  );
}

function Faq({ ctx, faq }: { ctx: Ctx; faq: FaqItem[] }) {
  return (
    <Frame className="p-5">
      <div className={cn("grid gap-5", !ctx.mobile && "grid-cols-[.8fr_1.4fr]")}>
        <div>
          <Badge k="faq.badge" ctx={ctx} />
          <T as="h3" k="faq.title" ctx={ctx} className={`${SANS} mt-3 block text-[28px] font-bold leading-[.93] tracking-[-.045em]`} />
          <T as="p" k="faq.subtitle" ctx={ctx} className="mt-2 block text-[12px] leading-snug text-pub-on-night/75" />
          <T k="faq.link" ctx={ctx} className="mt-3 !inline-flex rounded-lg border-2 border-pub-lime/70 px-3 py-1.5 text-[11px] font-bold text-pub-lime" />
        </div>
        <div className="border-b border-white/20">
          {faq.slice(0, 6).map((it, i) => (
            <div key={i} className="border-t border-white/20 py-2.5">
              <div className="flex items-center gap-2">
                <span className={`${DISPLAY} text-[15px] font-semibold ${i === 0 ? "text-pub-lime" : "text-pub-on-night/40"}`}>0{i + 1}</span>
                <span className={`${SANS} flex-1 text-[13px] font-bold leading-tight`}>{it.q}</span>
                <Plus className={cn("size-4 shrink-0", i === 0 ? "rotate-45 text-pub-lime" : "text-white/60")} aria-hidden />
              </div>
              {i === 0 ? <p className="mt-1.5 pl-7 text-[11px] leading-snug text-pub-on-night/80">{it.a}</p> : null}
            </div>
          ))}
          {faq.length > 6 ? <p className="pt-2 text-[10px] text-pub-on-night-dim">…y {faq.length - 6} más</p> : null}
        </div>
      </div>
    </Frame>
  );
}

function Contact({ ctx }: { ctx: Ctx }) {
  return (
    <Frame className="p-5">
      <div className={cn("grid gap-4", !ctx.mobile && "grid-cols-[1.05fr_1fr] items-center")}>
        <div>
          <Badge k="contact.badge" ctx={ctx} />
          <T as="h3" k="contact.title" ctx={ctx} className={`${SANS} mt-3 block text-[26px] font-bold leading-[.95] tracking-[-.04em]`} />
          <T as="p" k="contact.text" ctx={ctx} className="mt-2 block text-[12px] leading-relaxed text-pub-on-night/85" />
        </div>
        <div className="space-y-2 rounded-xl border border-pub-lime/50 bg-pub-night-2/80 p-3" aria-hidden>
          {["Nombre", "Email", "Tu consulta"].map((l) => (
            <div key={l} className="rounded-md border border-pub-line-dark px-2.5 py-1.5 text-[10.5px] text-pub-on-night-dim">{l}</div>
          ))}
          <div className="rounded-md bg-pub-lime py-1.5 text-center text-[11px] font-bold text-pub-night">Enviar</div>
        </div>
      </div>
    </Frame>
  );
}

function Nav({ ctx }: { ctx: Ctx }) {
  const item = (k: string) => <T k={k} ctx={ctx} className="rounded-full px-2.5 py-1.5 text-[12px] font-medium text-pub-on-night-dim" />;
  return (
    <Frame className="flex justify-center px-4 py-8">
      <div className="flex flex-wrap items-center justify-center gap-x-1 gap-y-1 rounded-2xl border border-pub-line-dark/70 bg-pub-night-2/80 px-3 py-2">
        {item("nav.home")}
        {item("nav.guides")}
        {item("nav.catalog")}
        <span aria-hidden className="mx-2 flex size-10 items-center justify-center rounded-full border border-pub-lime/60 bg-pub-night text-pub-lime">✦</span>
        {item("nav.appointments")}
        {item("nav.contact")}
        <T k="nav.cta" ctx={ctx} className="ml-1 !inline-flex rounded-full bg-pub-lime px-4 py-1.5 text-[12px] font-semibold text-pub-night" />
      </div>
    </Frame>
  );
}

function Footer({ ctx }: { ctx: Ctx }) {
  return (
    <Frame>
      <div className="p-5">
        <div className="mb-3 text-[15px] font-semibold text-pub-lime">{ctx.brandName}</div>
        <T as="p" k="footer.about" ctx={ctx} className="block max-w-sm text-[12px] leading-relaxed text-pub-on-night-dim" />
      </div>
      <div className="border-t border-pub-line-dark px-5 py-3">
        <T as="p" k="footer.legal" ctx={ctx} className="block text-[10.5px] leading-relaxed text-pub-on-night-dim" />
      </div>
    </Frame>
  );
}

function PageHeroPv({ ctx, id, cta }: { ctx: Ctx; id: string; cta?: boolean }) {
  const strong = `${id}.lead_strong`;
  const hasStrong = ctx.v[strong] !== undefined;
  return (
    <Frame>
      <div className="p-5 pt-10">
        <T k={`${id}.eyebrow`} ctx={ctx} className="h-[20px] items-center rounded-[3px] bg-pub-lime px-2 font-mono text-[9px] uppercase tracking-[.14em] text-pub-night !inline-flex" />
        <T as="h3" k={`${id}.title`} ctx={ctx} className={`${DISPLAY} mt-3 block text-[52px] font-semibold leading-[.86]`} />
        <p className={`${SANS} mt-3 max-w-[40ch] text-[14px] font-medium leading-[1.25] tracking-[-.01em] text-pub-on-night/90`}>
          {hasStrong ? <T k={strong} ctx={ctx} className="font-bold text-pub-on-night" /> : null}
          {hasStrong ? " " : null}
          <T k={`${id}.lead`} ctx={ctx} />
        </p>
      </div>
      {cta ? (
        <div className="border-t border-pub-line-dark bg-pub-night-2/60 p-5 text-center">
          <T as="h3" k={`${id}.cta_title`} ctx={ctx} className={`${SANS} block text-[22px] font-bold leading-[.95] tracking-[-.03em]`} />
          <T as="p" k={`${id}.cta_text`} ctx={ctx} className="mx-auto mt-2 block max-w-sm text-[12px] text-pub-on-night/85" />
          <Btn k={`${id}.cta_button`} ctx={ctx} />
        </div>
      ) : null}
    </Frame>
  );
}

export function GroupPreview({ group, v, faq, focus, mobile, brandName = "Tu ONG" }: { group: string; v: V; faq: FaqItem[]; focus: string | null; mobile: boolean; brandName?: string }) {
  const ctx: Ctx = { v, focus, mobile, brandName };
  switch (group) {
    case "hero": return <Hero ctx={ctx} />;
    case "quote": return <Quote ctx={ctx} />;
    case "club": return <Club ctx={ctx} />;
    case "steps": return <Steps ctx={ctx} />;
    case "paths": return <Paths ctx={ctx} />;
    case "alcance": return <Alcance ctx={ctx} />;
    case "outro": return <Outro ctx={ctx} />;
    case "faq": return <Faq ctx={ctx} faq={faq} />;
    case "contact": return <Contact ctx={ctx} />;
    case "nav": return <Nav ctx={ctx} />;
    case "footer": return <Footer ctx={ctx} />;
    case "p_guias": return <PageHeroPv ctx={ctx} id="guias" cta />;
    case "p_catalogo": return <PageHeroPv ctx={ctx} id="catalogo" />;
    case "p_turnos": return <PageHeroPv ctx={ctx} id="turnos" />;
    case "p_asociarme": return <PageHeroPv ctx={ctx} id="asociarme" />;
    case "p_contacto": return <PageHeroPv ctx={ctx} id="contacto" />;
    default: return null;
  }
}

/** Texto plano de un campo (para el título de la vista previa y accesibilidad). */
export const previewLabel = (s: string) => plain(s);
