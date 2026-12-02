"use client";

// Portada inmersiva: hero con título gigante que se funde (niebla verde) hacia el contenido,
// cita que se revela palabra por palabra, foto que se expande hasta ocupar toda la pantalla
// con los respaldos del club encima, pasos "Cómo funciona" sobre foto y galería acordeón de
// caminos. Las fotos son texturas de fondo configurables desde el admin (Ajustes → Imágenes
// del sitio). GSAP + ScrollTrigger (el scroll suave vive en <SmoothScroll /> del layout).

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { AsociacionModal } from "@/components/publico/asociacion/asociacion-modal";
import { TurnosToast } from "@/components/publico/asociacion/turnos-toast";
import { FocalImage } from "@/components/publico/landing/focal-image";
import type { LandingMedia, SlotId } from "@/lib/landing/media";

const DISPLAY = "font-[family-name:var(--font-oswald)] uppercase";
const SANS = "font-pub-serif"; // token histórico: hoy es Bricolage Grotesque (sans de display)
const focus = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pub-lime";

const QUOTE =
  "Cultivar es un derecho, no un trámite — un club social con respaldo legal y médico real, hecho para acompañarte.".split(" ");
const HIGHLIGHT = new Set(["derecho,", "trámite"]);

const TRUST = [
  { k: "Médicos", t: "Médicos del REFEPS", d: "Profesionales con matrícula verificable." },
  { k: "Marco legal", t: "Ley 27.350", d: "Todo dentro del marco legal vigente." },
  { k: "Tus datos", t: "Confidencialidad", d: "Tus datos de salud, con reserva (Ley 25.326)." },
];

const STEPS = [
  { t: "Te asociás", d: "Un clic. Elegís tu camino: con o sin REPROCANN." },
  { t: "Te acompañamos", d: "Si te falta, turno con un médico del REFEPS." },
  { t: "Gestionamos", d: "Cargamos tus datos y la solicitud ante el REPROCANN." },
  { t: "Sos parte", d: "Cultivo, aceites y comunidad, con respaldo legal." },
];

type Path = { slot: SlotId; n: string; title: string; tags: string[]; body: string; cta: string; href: string; alt: string };
const PATHS: Path[] = [
  {
    slot: "path1",
    n: "01",
    title: "Ya tengo REPROCANN",
    tags: ["Con REPROCANN", "Alta directa"],
    body: "Cargás tus datos y un asesor del club cierra tu asociación. Sin vueltas.",
    cta: "Asociarme",
    href: "/asociarme",
    alt: "Planta de cannabis alta en un cuarto de cultivo",
  },
  {
    slot: "path2",
    n: "02",
    title: "Quiero tramitarlo",
    tags: ["Sin REPROCANN", "Turno médico"],
    body: "Te acompañamos: turno con un médico del REFEPS y gestionamos tu solicitud ante el REPROCANN.",
    cta: "Reservar turno",
    href: "/turnos",
    alt: "Planta de cannabis verde y fresca",
  },
  {
    slot: "path3",
    n: "03",
    title: "Sos parte",
    tags: ["Club social · ONG", "Comunidad"],
    body: "Cultivo, aceites y comunidad, con respaldo legal.",
    cta: "Quiero asociarme",
    href: "/asociarme",
    alt: "Flor de cannabis de hojas violetas",
  },
  {
    slot: "path4",
    n: "04",
    title: "Aprender primero",
    tags: ["Guías", "A tu ritmo"],
    body: "Guías para entender el marco legal y el proceso antes de dar ningún paso.",
    cta: "Ver guías",
    href: "/guias",
    alt: "Macro de una flor de cannabis con tricomas",
  },
];

export function ImmersiveHome({ media }: { media: LandingMedia }) {
  const root = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(0);
  const [modal, setModal] = useState<{ open: boolean; initial: "si" | null }>({ open: false, initial: null });
  const [turnosOpen, setTurnosOpen] = useState(false);
  const closeModal = () => setModal((m) => ({ ...m, open: false }));
  // Nunca dos superposiciones a la vez: abrir una cierra la otra.
  const openModal = (initial: "si" | null) => {
    setTurnosOpen(false);
    setModal({ open: true, initial });
  };
  const openTurnos = () => {
    setModal((m) => ({ ...m, open: false }));
    setTurnosOpen(true);
  };

  useEffect(() => {
    const el = root.current;
    if (!el) return;
    gsap.registerPlugin(ScrollTrigger);
    const q = gsap.utils.selector(el);
    const mm = gsap.matchMedia();
    let refreshTimer: ReturnType<typeof setTimeout> | undefined;

    mm.add("(prefers-reduced-motion: no-preference)", () => {
      // 1 — Hero: el título se desenfoca y una niebla verde sube hasta el contenido
      gsap
        .timeline({
          scrollTrigger: { trigger: q("[data-hero]")[0], start: "top top", end: "+=105%", pin: true, scrub: 0.6 },
        })
        .to(q("[data-hero-photo]"), { scale: 1.07, ease: "none" }, 0)
        .to(q("[data-hero-meta]"), { autoAlpha: 0, y: -30, ease: "power1.in", duration: 0.22 }, 0)
        // Relleno de color guiado por el scroll: el título nace contorneado y se llena de lima de izquierda a derecha.
        .fromTo(q("[data-title-fill]"), { clipPath: "inset(0% 100% 0% 0%)" }, { clipPath: "inset(0% 0% 0% 0%)", ease: "none", duration: 0.5 }, 0)
        .to(q("[data-title]"), { filter: "blur(16px)", opacity: 0, yPercent: -12, scale: 1.04, ease: "power1.in", duration: 0.4 }, 0.55)
        .fromTo(q("[data-fog]"), { yPercent: 100 }, { yPercent: 0, immediateRender: true, ease: "power1.inOut", duration: 0.8 }, 0.15)
        .fromTo(q("[data-fog-b]"), { xPercent: -14 }, { xPercent: 14, ease: "none", duration: 1 }, 0);

      // 2 — Etiqueta circulada + cita palabra por palabra
      const ring = el.querySelector<SVGPathElement>("[data-ring]");
      if (ring) {
        const len = ring.getTotalLength();
        gsap.set(ring, { strokeDasharray: len, strokeDashoffset: len });
        gsap.to(ring, {
          strokeDashoffset: 0,
          ease: "none",
          scrollTrigger: { trigger: q("[data-label]")[0], start: "top 85%", end: "top 45%", scrub: true },
        });
      }
      gsap.fromTo(
        q("[data-w]"),
        { opacity: 0.12 },
        {
          opacity: 1,
          stagger: 0.08,
          ease: "none",
          scrollTrigger: { trigger: q("[data-quote]")[0], start: "top 78%", end: "bottom 45%", scrub: true },
        },
      );

      // 3 — "Nuestro club": la foto crece desde su recuadro hasta ocupar toda la pantalla,
      // el texto se retira y los respaldos suben encima.
      const club = gsap.matchMedia();
      club.add(
        { wide: "(min-width: 768px)", narrow: "(max-width: 767px)" },
        (ctx) => {
          const wide = Boolean(ctx.conditions?.wide);
          gsap
            .timeline({
              scrollTrigger: { trigger: q("[data-club]")[0], start: "top top", end: "+=110%", pin: true, scrub: 0.6 },
            })
            .fromTo(
              q("[data-club-img]"),
              { clipPath: wide ? "inset(15% 4.5% 15% 39%)" : "inset(54% 5% 10% 5%)" },
              { clipPath: "inset(0% 0% 0% 0%)", ease: "power2.inOut", duration: 0.55 },
              0,
            )
            .fromTo(q("[data-club-photo]"), { scale: 1.08 }, { scale: 1, ease: "none", duration: 1 }, 0)
            .to(q("[data-club-text]"), { opacity: 0, x: wide ? -80 : 0, y: wide ? 0 : -40, ease: "power1.in", duration: 0.3 }, 0.1)
            .fromTo(q("[data-club-big]"), { autoAlpha: 0, y: 50 }, { autoAlpha: 1, y: 0, ease: "power3.out", duration: 0.25 }, 0.4)
            .fromTo(
              q("[data-trust]"),
              { y: 90, opacity: 0 },
              { y: 0, opacity: 1, stagger: 0.12, ease: "power3.out", duration: 0.28 },
              0.62,
            );
        },
      );

      // 4 — "Cómo funciona": los pasos aparecen de a uno sobre la foto
      gsap
        .timeline({
          scrollTrigger: { trigger: q("[data-steps]")[0], start: "top top", end: "+=100%", pin: true, scrub: 0.6 },
        })
        .fromTo(q("[data-steps-photo]"), { scale: 1.07 }, { scale: 1, ease: "none", duration: 1 }, 0)
        .from(q("[data-steps-head]"), { y: 50, opacity: 0, ease: "power3.out", duration: 0.2 }, 0)
        .from(q("[data-step]"), { y: 100, opacity: 0, scale: 0.94, stagger: 0.18, ease: "power3.out", duration: 0.3 }, 0.12)
        .fromTo(q("[data-steps-line]"), { scaleX: 0 }, { scaleX: 1, ease: "none", duration: 0.7, transformOrigin: "left center" }, 0.12);

      // 5 — Acordeón: los paneles suben escalonados
      gsap.from(q("[data-panel]"), {
        y: 90,
        opacity: 0,
        stagger: 0.1,
        duration: 1,
        ease: "power3.out",
        scrollTrigger: { trigger: q("[data-accordion]")[0], start: "top 82%" },
      });

      // Las fuentes y fotos cambian alturas: se recalculan los puntos de scroll.
      refreshTimer = setTimeout(() => ScrollTrigger.refresh(), 600);

      return () => club.revert();
    });

    return () => {
      clearTimeout(refreshTimer);
      mm.revert();
    };
  }, []);

  const hero = media.hero;
  const intro = media.intro;
  const steps = media.steps;

  return (
    <div ref={root} className="relative bg-pub-night text-pub-on-night">
      {/* Grilla de 6 columnas (decorativa) */}
      <div aria-hidden className="pointer-events-none absolute inset-0 z-30 mx-[15px] hidden grid-cols-6 md:grid">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="border-l border-white/[.07] last:border-r" />
        ))}
      </div>

      {/* 1 — Hero */}
      <section data-hero aria-label="Bienvenida" className="relative isolate h-dvh min-h-[640px] overflow-hidden bg-pub-night">
        <div data-hero-photo className="absolute inset-0">
          <FocalImage src={hero.src} cfg={hero} priority />
        </div>
        <div className="absolute inset-0 bg-pub-night" style={{ opacity: hero.overlay }} />
        <div className="absolute inset-0 bg-gradient-to-b from-pub-night/40 via-transparent to-pub-night/70" />

        <div data-hero-meta className="absolute inset-x-0 top-[13vh] z-10 px-5 sm:px-[4.5vw] md:top-[20vh]">
          <div className="mx-auto grid max-w-[1400px] items-center gap-7 md:grid-cols-[1.15fr_1fr] md:gap-12 max-md:text-center">
            <div>
              <p className="inline-flex h-[22px] items-center rounded-[3px] bg-pub-lime px-2.5 font-mono text-[10.5px] uppercase tracking-[.16em] text-pub-night">
                Club social de cultivo · ONG · Ley 27.350
              </p>
              <p className={`${SANS} mt-5 text-[clamp(32px,4vw,64px)] font-bold leading-[.98] tracking-[-.035em]`}>
                Tu ONG más cerca.
                <span className="block font-semibold text-pub-on-night/80 max-md:hidden">
                  Cannabis medicinal con respaldo legal y médico real.
                </span>
              </p>
              <div className="mt-7 flex gap-3 max-md:justify-center md:mt-9">
                <button
                  type="button"
                  onClick={() => openModal(null)}
                  className={`cta-anim group relative inline-flex min-h-14 flex-1 items-center justify-center overflow-hidden rounded-xl bg-pub-lime px-7 text-lg font-bold text-pub-night md:min-h-[4.25rem] md:flex-none md:px-10 md:text-xl ${focus}`}
                  style={{ animation: "cta-glow 2.4s ease-in-out infinite" }}
                >
                  <span aria-hidden className="cta-anim pointer-events-none absolute inset-y-0 left-0 w-1/3 bg-white/50 blur-md" style={{ animation: "cta-shine 3.2s ease-in-out infinite" }} />
                  <span className="relative">Quiero asociarme</span>
                  <span aria-hidden className="cta-anim relative ml-3" style={{ animation: "cta-nudge 1.4s ease-in-out infinite" }}>→</span>
                </button>
                <Link
                  href="/#como-funciona"
                  className={`inline-flex min-h-14 flex-1 items-center justify-center rounded-xl border-2 border-white/60 bg-white/10 px-7 text-lg font-bold backdrop-blur-md transition hover:bg-white hover:text-pub-night md:min-h-[4.25rem] md:flex-none md:px-10 md:text-xl ${focus}`}
                >
                  Más información
                </Link>
              </div>
            </div>

            {/* CTA principal: borde de luz que gira + brillo que respira + flota */}
            <aside aria-label="Empezá tu asociación" className="cta-anim md:justify-self-end md:w-[min(430px,100%)]" style={{ animation: "cta-float 4.5s ease-in-out infinite" }}>
              <div className="relative overflow-hidden rounded-3xl p-[3px]">
                <div
                  aria-hidden
                  className="cta-anim absolute left-1/2 top-1/2 aspect-square w-[220%] -translate-x-1/2 -translate-y-1/2"
                  style={{
                    background: "conic-gradient(from 0deg, transparent 0 55%, #b8f24a 80%, #eaffb0 92%, transparent 100%)",
                    animation: "cta-spin 3.6s linear infinite",
                  }}
                />
                <div className="relative rounded-[1.35rem] bg-pub-night/90 p-6 backdrop-blur-xl md:p-8 max-md:text-left">
                  <div className="flex items-center gap-3">
                    <span aria-hidden className="cta-anim size-3 rounded-full bg-pub-lime" style={{ animation: "cta-glow 1.8s ease-in-out infinite" }} />
                    <h2 className={`${SANS} text-2xl font-bold tracking-[-.03em] md:text-[34px] md:leading-none`}>Empezá tu asociación</h2>
                  </div>
                  <p className="mt-2 text-base text-pub-on-night-dim md:mt-3 md:text-lg">¿Tenés REPROCANN activo?</p>
                  <div className="mt-4 space-y-2.5 md:mt-5 md:space-y-3">
                    <button
                      type="button"
                      onClick={() => openModal("si")}
                      className={`cta-anim flex min-h-14 w-full items-center justify-between rounded-xl bg-pub-lime px-5 text-left text-lg font-bold text-pub-night hover:brightness-95 md:min-h-16 md:text-xl ${focus}`}
                      style={{ animation: "cta-glow 2.4s ease-in-out infinite" }}
                    >
                      <span>Sí, ya lo tengo</span>
                      <span aria-hidden className="cta-anim" style={{ animation: "cta-nudge 1.4s ease-in-out infinite" }}>→</span>
                    </button>
                    <button
                      type="button"
                      onClick={openTurnos}
                      className={`flex min-h-14 w-full items-center justify-between rounded-xl border-2 border-pub-lime/70 px-5 text-left text-lg font-bold text-pub-lime transition hover:bg-pub-lime hover:text-pub-night md:min-h-16 md:text-xl ${focus}`}
                    >
                      <span>No, todavía no</span>
                      <span aria-hidden>→</span>
                    </button>
                  </div>
                </div>
              </div>
            </aside>
          </div>
        </div>

        <h1
          data-title
          className={`${DISPLAY} pointer-events-none absolute inset-x-0 bottom-[3vh] z-10 whitespace-nowrap text-center text-[14.4vw] font-semibold leading-[.82] tracking-[-.005em] will-change-transform max-md:bottom-[11vh]`}
        >
          <span className="relative inline-block">
            <span className="text-transparent [-webkit-text-stroke:2px_rgba(234,244,236,.9)]">The Green God<span className="sr-only">, tu ONG más cerca</span></span>
            <span aria-hidden data-title-fill className="absolute inset-0 text-pub-lime [clip-path:inset(0_100%_0_0)] motion-reduce:[clip-path:none]">The Green God</span>
          </span>
        </h1>

        {/* Niebla verde que sube */}
        <div data-fog aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 z-20 h-[170%] motion-reduce:hidden">
          <div className="absolute inset-0 bg-[linear-gradient(to_top,#0f2a1e_0,#0f2a1e_58%,rgba(15,42,30,.92)_68%,rgba(15,42,30,.6)_80%,transparent_100%)]" />
          <div data-fog-b className="absolute inset-x-[-20%] top-[8%] h-[34%] bg-[radial-gradient(60%_60%_at_30%_60%,rgba(44,117,84,.5),transparent_70%),radial-gradient(50%_55%_at_75%_40%,rgba(184,242,74,.12),transparent_70%)] blur-2xl" />
        </div>
      </section>

      {/* 2 — Cita editorial */}
      <section id="club" aria-labelledby="club-quote" className="relative z-10 -mt-[45vh] bg-pub-night px-5 pb-[14vh] pt-[10vh] sm:px-[4.5vw] motion-reduce:mt-0 motion-reduce:pt-[12vh]">
        <div className="mx-auto max-w-[1480px] md:pl-[calc(100%/3)]">
          <div data-label className={`${SANS} relative mb-10 inline-block text-[clamp(18px,1.5vw,24px)] font-semibold tracking-[-.02em]`}>
            El club
            <svg aria-hidden viewBox="0 0 220 70" className="pointer-events-none absolute -left-8 -top-4 h-[calc(100%+32px)] w-[calc(100%+64px)]" fill="none" preserveAspectRatio="none">
              <path data-ring d="M18 38C8 20 60 6 112 6s102 12 100 30c-2 20-60 30-110 28S6 56 20 36" stroke="#b8f24a" strokeWidth="1.4" strokeLinecap="round" />
            </svg>
          </div>
          <p id="club-quote" data-quote className={`${SANS} text-[clamp(34px,5vw,84px)] font-bold leading-[.98] tracking-[-.04em] text-pub-on-night [text-indent:18%]`}>
            {QUOTE.map((w, i) => (
              <span key={i} data-w className={`mr-[.24em] inline-block [text-indent:0] ${HIGHLIGHT.has(w) ? "text-pub-lime" : ""}`}>
                {w}
              </span>
            ))}
          </p>
        </div>
      </section>

      {/* 3 — Nuestro club: la foto se expande a pantalla completa + respaldos */}
      <section data-club aria-labelledby="club-t" className="relative h-dvh min-h-[640px] overflow-hidden bg-pub-night-2">
        <div data-club-text className="absolute left-5 top-[14vh] z-10 max-w-[min(440px,88vw)] sm:left-[4.5vw] md:top-1/2 md:-translate-y-1/2">
          <h2 id="club-t" className={`${DISPLAY} text-[clamp(26px,2.4vw,38px)] font-semibold tracking-[.01em] text-pub-lime`}>
            Nuestro club
          </h2>
          <p className="mt-5 text-[17px] leading-[1.6] text-pub-on-night/90 md:text-lg">
            El club que te abre la puerta al cannabis medicinal, con respaldo legal y médico real. Te sumás, te cuidamos y te acompañamos en cada paso.
          </p>
          <p className="mt-4 text-[17px] leading-[1.6] text-pub-on-night-dim">Club social de cultivo · ONG · Ley 27.350.</p>
        </div>
        <div data-club-img className="absolute inset-0 z-[1] [clip-path:inset(54%_5%_10%_5%)] md:[clip-path:inset(15%_4.5%_15%_39%)] motion-reduce:[clip-path:none]">
          <div data-club-photo className="absolute inset-0">
            <FocalImage src={intro.src} cfg={intro} alt="Planta de cannabis en el cuarto de cultivo del club" />
          </div>
          <div className="absolute inset-0 bg-pub-night" style={{ opacity: intro.overlay }} />
          <div className="absolute inset-0 bg-gradient-to-t from-pub-night/80 via-transparent to-pub-night/30" />
        </div>
        {/* Mensaje que ocupa el centro-izquierda una vez que la foto llena la pantalla */}
        <div data-club-big className="absolute left-5 top-[17vh] z-10 max-w-[min(760px,90vw)] sm:left-[4.5vw] md:top-[19vh] motion-reduce:hidden" style={{ visibility: "hidden" }}>
          <p className="inline-flex h-[22px] items-center rounded-[3px] bg-pub-lime px-2.5 font-mono text-[10.5px] uppercase tracking-[.16em] text-pub-night">
            Club social de cultivo · ONG · Ley 27.350
          </p>
          <p className={`${SANS} mt-5 text-[clamp(34px,4.8vw,78px)] font-bold leading-[.96] tracking-[-.04em] [text-shadow:0_2px_30px_rgba(0,0,0,.45)]`}>
            Te sumás, <span className="text-pub-lime">te cuidamos</span> y te acompañamos en cada paso.
          </p>
        </div>
        <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 z-[5] h-[55%] bg-gradient-to-t from-pub-night via-pub-night/70 to-transparent" />
        <ul className="absolute inset-x-0 bottom-[4vh] z-10 mx-auto grid max-w-[1400px] gap-0 px-5 sm:px-[4.5vw] md:grid-cols-3">
          {TRUST.map((i, n) => (
            <li key={i.t} data-trust className="border-t-2 border-pub-lime py-3 md:py-4 md:pr-8 md:[&:not(:first-child)]:pl-8 md:[&:not(:first-child)]:border-l md:[&:not(:first-child)]:border-l-white/20">
              <span aria-hidden className="font-mono text-[11px] uppercase tracking-[.16em] text-pub-lime">0{n + 1} · {i.k}</span>
              <h3 className={`${DISPLAY} mt-1.5 text-[clamp(22px,2.4vw,38px)] font-semibold leading-[.95]`}>{i.t}</h3>
              <p className="mt-1.5 max-w-[34ch] text-[15px] leading-relaxed text-pub-on-night/80 md:text-base">{i.d}</p>
            </li>
          ))}
        </ul>
      </section>

      {/* 4 — Cómo funciona: pasos sobre foto de fondo */}
      <section data-steps id="como-funciona" aria-labelledby="como-funciona-t" className="relative isolate h-dvh min-h-[640px] overflow-hidden bg-pub-night">
        <div data-steps-photo className="absolute inset-0">
          <FocalImage src={steps.src} cfg={steps} />
        </div>
        <div className="absolute inset-0 bg-pub-night" style={{ opacity: steps.overlay }} />
        <div className="relative z-10 mx-auto flex h-full max-w-[1400px] flex-col justify-center px-5 sm:px-[4.5vw]">
          <div data-steps-head>
            <p className="inline-flex h-[22px] items-center rounded-[3px] bg-pub-lime px-2.5 font-mono text-[10.5px] uppercase tracking-[.16em] text-pub-night">Paso a paso</p>
            <h2 id="como-funciona-t" className={`${SANS} mt-4 text-[clamp(38px,6vw,100px)] font-bold leading-[.95] tracking-[-.04em]`}>
              Cómo funciona
            </h2>
          </div>
          <div className="relative mt-8 md:mt-14">
            <div data-steps-line aria-hidden className="absolute left-0 right-0 top-0 hidden h-[3px] origin-left bg-pub-lime md:block" />
            <ol className="grid grid-cols-2 gap-x-5 gap-y-8 md:grid-cols-4 md:gap-x-0 md:pt-6">
              {STEPS.map((s, i) => (
                <li key={s.t} data-step className="md:pr-8 md:[&:not(:first-child)]:border-l md:[&:not(:first-child)]:border-l-white/20 md:[&:not(:first-child)]:pl-8">
                  <span aria-hidden className={`${DISPLAY} block text-[clamp(56px,8vw,140px)] font-semibold leading-[.8] text-pub-lime`}>0{i + 1}</span>
                  <h3 className={`${DISPLAY} mt-4 text-[clamp(22px,2.2vw,36px)] font-semibold leading-none`}>{s.t}</h3>
                  <p className="mt-2 max-w-[28ch] text-sm leading-relaxed text-pub-on-night/80 md:text-base">{s.d}</p>
                </li>
              ))}
            </ol>
          </div>
        </div>
      </section>

      {/* 5 — Acordeón de caminos */}
      <section id="caminos" aria-labelledby="caminos-t" className="relative bg-pub-night px-5 py-[14vh] sm:px-[4.5vw]">
        <div className="mx-auto max-w-[1480px]">
          <div className="mb-8 flex items-end justify-between gap-6">
            <h2 id="caminos-t" className={`${SANS} text-[clamp(36px,5vw,84px)] font-bold leading-[.95] tracking-[-.04em]`}>
              Elegí tu camino
            </h2>
            <p className={`${SANS} hidden max-w-[18ch] text-xl font-medium leading-tight tracking-[-.02em] text-pub-on-night-dim md:block`}>Cuatro formas de empezar, una sola puerta.</p>
          </div>
          <div data-accordion className="flex h-[135dvh] flex-col md:h-[74dvh] md:min-h-[540px] md:flex-row">
            {PATHS.map((p, i) => {
              const on = active === i;
              const cfg = media[p.slot];
              return (
                <article
                  key={p.slot}
                  data-panel
                  tabIndex={0}
                  aria-current={on ? "true" : undefined}
                  aria-label={p.title}
                  onMouseEnter={() => setActive(i)}
                  onFocus={() => setActive(i)}
                  onClick={() => setActive(i)}
                  className="relative min-h-0 min-w-0 cursor-pointer overflow-hidden border-l border-pub-line-dark bg-pub-night text-pub-on-night outline-none transition-[flex-grow] duration-[900ms] ease-[cubic-bezier(.7,0,.2,1)] focus-visible:ring-2 focus-visible:ring-pub-lime"
                  style={{ flex: `${on ? 5 : 1} 1 0%` }}
                >
                  <div className={`absolute inset-0 transition-all duration-[900ms] ease-[cubic-bezier(.7,0,.2,1)] ${on ? "scale-100 blur-0 brightness-[.8]" : "scale-110 blur-[7px] brightness-[.55]"}`}>
                    <FocalImage src={cfg.src} cfg={cfg} alt={p.alt} />
                  </div>
                  <div className="absolute inset-0 bg-pub-night" style={{ opacity: cfg.overlay }} />
                  <div className={`absolute inset-0 bg-gradient-to-t from-pub-night/95 via-pub-night/50 to-pub-night/55 transition-opacity duration-700 ${on ? "opacity-100" : "opacity-60"}`} />
                  <span aria-hidden className={`${DISPLAY} absolute left-4 top-4 text-sm tracking-[.12em] opacity-80`}>{p.n}</span>
                  <h3 className={`${SANS} absolute left-6 top-8 max-w-[11ch] text-[clamp(32px,3.8vw,60px)] font-bold leading-[.95] tracking-[-.035em] transition-all duration-700 ${on ? "translate-y-0 opacity-100 delay-300" : "translate-y-3 opacity-0"}`}>
                    {p.title}
                  </h3>
                  <div className={`absolute inset-x-6 bottom-6 transition-all duration-700 ${on ? "translate-y-0 opacity-100 delay-[350ms]" : "pointer-events-none translate-y-4 opacity-0"}`}>
                    <p className="flex flex-wrap items-center gap-x-3 text-[17px] font-medium">
                      {p.tags.map((t, k) => (
                        <span key={t} className="flex items-center gap-3">
                          {k > 0 && <span aria-hidden className="h-4 w-px bg-white/60" />}
                          {t}
                        </span>
                      ))}
                    </p>
                    <p className="mt-3 max-w-[34ch] text-[17px] leading-snug text-white/90">{p.body}</p>
                    <Link href={p.href} tabIndex={on ? 0 : -1} className={`mt-5 inline-flex min-h-12 items-center rounded-lg bg-pub-lime px-6 text-base font-bold text-pub-night hover:brightness-95 ${focus}`}>
                      {p.cta} <span aria-hidden className="ml-2">→</span>
                    </Link>
                  </div>
                  <span aria-hidden className={`${DISPLAY} absolute left-6 top-1/2 -translate-y-1/2 text-lg tracking-[.08em] transition-opacity duration-500 md:hidden ${on ? "opacity-0" : "opacity-90"}`}>
                    {p.title}
                  </span>
                  <span
                    aria-hidden
                    className={`${DISPLAY} absolute bottom-5 left-1/2 hidden -translate-x-1/2 text-[15px] tracking-[.1em] [writing-mode:vertical-rl] transition-opacity duration-500 md:block ${on ? "opacity-0" : "opacity-90"}`}
                  >
                    {p.title}
                  </span>
                </article>
              );
            })}
          </div>
        </div>
      </section>

      <TurnosToast open={turnosOpen} onClose={() => setTurnosOpen(false)} onDone={() => setTurnosOpen(false)} />
      <AsociacionModal open={modal.open} initialChoice={modal.initial} onClose={closeModal} />
    </div>
  );
}
