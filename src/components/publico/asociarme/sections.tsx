import Link from "next/link";
import { getBranding } from "@/lib/brand/branding";
import { brandIdentity } from "@/lib/brand/identity";
import { ArrowRight } from "lucide-react";
import { Reveal } from "@/components/publico/motion/reveal";
import type { FaqItem } from "@/lib/site-copy/schema";
import { FaqSection } from "@/components/publico/faq";
import { ScrollReveal } from "@/components/publico/landing/scroll-reveal";
import { CtaBand } from "@/components/publico/landing/cta-band";
import type { SlotConfig } from "@/lib/landing/media";

const focus = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pub-lime";
const DISPLAY = "font-[family-name:var(--font-oswald)] uppercase";
const h2 = "font-pub-serif text-[clamp(34px,4.8vw,76px)] font-bold leading-[.97] tracking-[-.04em] text-pub-on-night";

function SectionHead({ eyebrow, title, lead }: { eyebrow: string; title: string; lead?: string }) {
  return (
    <div className="max-w-3xl max-md:text-center">
      <p className="inline-flex h-[22px] items-center rounded-[3px] bg-pub-lime px-2.5 font-mono text-[10.5px] uppercase tracking-[.16em] text-pub-night">{eyebrow}</p>
      <h2 className={`mt-4 ${h2}`}>{title}</h2>
      {lead && <p className="mt-5 font-pub-serif text-[clamp(18px,1.5vw,24px)] font-medium leading-snug tracking-[-.02em] text-pub-on-night-dim">{lead}</p>}
    </div>
  );
}

// Sellos de confianza bajo el título del hero: líneas finas con numeral, sin íconos ni círculos.
const SEALS = ["ONG constituida e inscripta en el REPROCANN", "Médicos del REFEPS", "Datos protegidos (Ley 25.326)"];

export function TrustSeals() {
  return (
    <ul className="mt-8 max-w-md divide-y divide-white/20 border-y border-white/20 max-md:mx-auto">
      {SEALS.map((t, i) => (
        <li key={t} className="flex items-center gap-4 py-3 text-left">
          <span aria-hidden className="font-mono text-[11px] tracking-[.16em] text-pub-lime">0{i + 1}</span>
          <span className={`${DISPLAY} text-[clamp(15px,1.3vw,20px)] font-medium tracking-[.04em]`}>{t}</span>
        </li>
      ))}
    </ul>
  );
}

// Columna editorial: filete lima arriba, número/etiqueta, título condensado y texto. Sin cajas.
const col =
  "border-t-2 border-pub-lime pt-5 sm:pr-8 lg:[&:not(:nth-child(3n+1))]:border-l lg:[&:not(:nth-child(3n+1))]:border-l-white/20 lg:[&:not(:nth-child(3n+1))]:pl-8";

const BENEFITS: { t: string; d: string }[] = [
  {
    t: "Acompañamiento de punta a punta",
    d: "No te dejamos solo con el trámite: te guiamos desde que te asociás hasta que tu autorización queda cargada.",
  },
  {
    t: "Respaldo legal real",
    d: "Somos una ONG constituida, inscripta en el REPROCANN, y trabajamos dentro del marco de la Ley 27.350.",
  },
  { t: "Médicos habilitados", d: "Tu consulta es con profesionales inscriptos en el REFEPS, con matrícula verificable." },
  { t: "Gestionamos tu trámite", d: "Cargamos tus datos y tu solicitud ante el REPROCANN para evitar errores que demoran." },
  {
    t: "Guías gratuitas y claras",
    d: "Tutoriales paso a paso sobre Mi Argentina, el alta en REPROCANN y la ley, siempre disponibles.",
  },
  { t: "Tus datos, con reserva", d: "Tu información personal y de salud se trata con confidencialidad y solo con tu consentimiento." },
];

export async function Benefits() {
  const brand = brandIdentity(await getBranding());
  return (
    <section className="bg-pub-night-2 px-5 py-[14vh] sm:px-[4.5vw]" aria-labelledby="beneficios">
      <div className="mx-auto max-w-[1400px]">
        <Reveal>
          <div id="beneficios">
            <SectionHead
              eyebrow={`Por qué ${brand.name}`}
              title="Asociarte a un club que te cuida"
              lead="Un trámite que parece complicado se vuelve simple cuando alguien lo hace con vos."
            />
          </div>
        </Reveal>
        <ScrollReveal scrub>
          <ul className="mt-14 grid gap-y-12 sm:grid-cols-2 lg:grid-cols-3 lg:gap-y-16">
            {BENEFITS.map((b, i) => (
              <li key={b.t} data-rv className={col}>
                <span aria-hidden className="font-mono text-[11px] uppercase tracking-[.16em] text-pub-lime">0{i + 1}</span>
                <h3 className={`${DISPLAY} mt-2 max-w-[16ch] text-[clamp(26px,2.8vw,44px)] font-semibold leading-[.95]`}>{b.t}</h3>
                <p className="mt-3 max-w-[38ch] leading-relaxed text-pub-on-night/80">{b.d}</p>
              </li>
            ))}
          </ul>
        </ScrollReveal>
      </div>
    </section>
  );
}

const PATHS = [
  {
    t: "Ya tengo REPROCANN activo",
    tag: "Alta directa",
    steps: [
      "Completás el formulario con tus datos y los de tu REPROCANN.",
      "Revisás y firmás a mano, en pantalla, tu declaración jurada.",
      "Recibís la confirmación y nuestro equipo te contacta para el siguiente paso.",
    ],
    cta: { label: "Quiero asociarme", href: "#empezar" },
  },
  {
    t: "Todavía no tengo REPROCANN",
    tag: "Con turno médico",
    steps: [
      "Reservás un turno con un médico del REFEPS, online y sin salir de la página.",
      "Nuestro equipo te contacta, confirma el turno y coordina el pago.",
      "Te acompañamos en el alta y la vinculación hasta que quedes autorizado.",
    ],
    cta: { label: "Reservar mi turno", href: "/turnos" },
  },
];

export function Paths() {
  return (
    <section className="bg-pub-night px-5 py-[14vh] sm:px-[4.5vw]" aria-labelledby="caminos">
      <div className="mx-auto max-w-[1400px]">
        <Reveal>
          <div id="caminos">
            <SectionHead eyebrow="Tu camino" title="Dos caminos, un mismo destino" lead="Elegí el que corresponde a tu situación." />
          </div>
        </Reveal>
        <ScrollReveal scrub>
          <div className="mt-14 grid gap-16 md:grid-cols-2 md:gap-0">
            {PATHS.map((p, n) => (
              <div key={p.t} data-rv className={`flex flex-col border-t-2 border-pub-lime pt-6 md:pr-12 ${n > 0 ? "md:border-l md:border-l-white/20 md:pl-12" : ""}`}>
                <span className="font-mono text-[11px] uppercase tracking-[.16em] text-pub-lime">0{n + 1} · {p.tag}</span>
                <h3 className={`${DISPLAY} mt-3 text-[clamp(34px,4.4vw,72px)] font-semibold leading-[.92]`}>{p.t}</h3>
                <ol className="mt-8 flex-1 space-y-5">
                  {p.steps.map((s, i) => (
                    <li key={s} className="grid grid-cols-[56px_1fr] items-baseline gap-3 border-t border-white/15 pt-4">
                      <span aria-hidden className={`${DISPLAY} text-[clamp(28px,3vw,44px)] font-semibold leading-none text-pub-lime`}>0{i + 1}</span>
                      <span className="text-[17px] leading-relaxed text-pub-on-night/85">{s}</span>
                    </li>
                  ))}
                </ol>
                <Link
                  href={p.cta.href}
                  className={`mt-10 inline-flex min-h-14 items-center justify-center gap-3 self-start rounded-xl ${n === 0 ? "bg-pub-lime text-pub-night hover:brightness-95" : "border-2 border-pub-lime/70 text-pub-lime hover:bg-pub-lime hover:text-pub-night"} px-8 text-lg font-bold transition ${focus}`}
                >
                  {p.cta.label} <ArrowRight className="size-5" aria-hidden="true" />
                </Link>
              </div>
            ))}
          </div>
        </ScrollReveal>
      </div>
    </section>
  );
}

const NEEDS: { t: string; d: string }[] = [
  { t: "Tus datos personales", d: "Nombre, DNI, fecha de nacimiento, teléfono y correo." },
  { t: "Datos de tu REPROCANN", d: "Código de vinculación y número de trámite." },
  { t: "Tu domicilio y tratamiento", d: "Domicilio, médico tratante, matrícula y diagnóstico." },
  { t: "Tu firma", d: "Firmás con el dedo o el mouse, en la pantalla." },
];

export function Needs() {
  return (
    <section className="bg-pub-night-2 px-5 py-[14vh] sm:px-[4.5vw]" aria-labelledby="necesitas">
      <div className="mx-auto max-w-[1400px]">
        <Reveal>
          <div id="necesitas">
            <SectionHead
              eyebrow="Antes de empezar"
              title="Qué necesitás tener a mano"
              lead="Si ya tenés tu REPROCANN, tenés todo para asociarte en pocos minutos."
            />
          </div>
        </Reveal>
        <ScrollReveal scrub>
          <ul className="mt-14 grid gap-y-10 sm:grid-cols-2 lg:grid-cols-4 lg:gap-y-0">
            {NEEDS.map((n, i) => (
              <li
                key={n.t}
                data-rv
                className="border-t-2 border-pub-lime pt-5 sm:pr-8 lg:[&:not(:first-child)]:border-l lg:[&:not(:first-child)]:border-l-white/20 lg:[&:not(:first-child)]:pl-8"
              >
                <span aria-hidden className={`${DISPLAY} block text-[clamp(56px,7vw,120px)] font-semibold leading-[.8] text-pub-lime`}>0{i + 1}</span>
                <h3 className={`${DISPLAY} mt-4 text-[clamp(22px,2.2vw,36px)] font-semibold leading-none`}>{n.t}</h3>
                <p className="mt-2 max-w-[28ch] leading-relaxed text-pub-on-night/80">{n.d}</p>
              </li>
            ))}
          </ul>
        </ScrollReveal>
        <Reveal>
          <p className="mt-12 text-pub-on-night-dim max-md:text-center">
            ¿Todavía no tenés tu cuenta de Mi Argentina o tu código de vinculación?{" "}
            <Link href="/guias" className={`font-semibold text-pub-lime underline underline-offset-4 ${focus}`}>
              Mirá nuestras guías paso a paso
            </Link>
            .
          </p>
        </Reveal>
      </div>
    </section>
  );
}

export function AsociarmeFaq({ copy, items }: { copy?: Record<string, string>; items?: FaqItem[] }) {
  return <FaqSection id="dudas" copy={copy} items={items} />;
}

export function FinalCta({ cfg }: { cfg: SlotConfig }) {
  return (
    <CtaBand
      cfg={cfg}
      title="Empezá hoy, te acompañamos"
      text="Son unos minutos. Si algo no te cierra, nuestro equipo y el chat están para ayudarte."
      href="#empezar"
      label="Quiero asociarme"
    />
  );
}
