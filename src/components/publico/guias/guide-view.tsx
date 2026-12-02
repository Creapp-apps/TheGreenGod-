import Link from "next/link";
import { AlertTriangle, ArrowRight, Check, Clock, Lightbulb, X } from "lucide-react";
import { GUIAS, getGuide, type Callout, type Guide } from "@/lib/publico/guias";
import { GuideMock } from "./guide-mock";
import { InteractiveChecklist, ProblemsAccordion } from "./guide-extras";
import { PageHero } from "@/components/publico/landing/page-hero";
import { ScrollReveal } from "@/components/publico/landing/scroll-reveal";
import type { SlotConfig } from "@/lib/landing/media";

const focus = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pub-lime";

function CalloutBox({ c }: { c: Callout }) {
  const tip = c.kind === "tip";
  const Icon = tip ? Lightbulb : AlertTriangle;
  return (
    <div
      className={
        "mt-4 flex gap-3 rounded-xl border p-4 text-sm leading-relaxed " +
        (tip ? "border-pub-lime/40 bg-pub-lime/10 text-pub-on-night" : "border-amber-400/50 bg-amber-400/10 text-pub-on-night")
      }
    >
      <Icon className={"mt-0.5 size-5 shrink-0 " + (tip ? "text-pub-lime" : "text-amber-300")} aria-hidden="true" />
      <p>
        <strong className={tip ? "text-pub-lime" : "text-amber-300"}>{tip ? "Tip: " : "Importante: "}</strong>
        {c.text}
      </p>
    </div>
  );
}

const H2 = ({ children }: { children: React.ReactNode }) => (
  <h2 className="font-pub-serif text-2xl font-semibold leading-tight text-pub-on-night sm:text-3xl">{children}</h2>
);

export function GuideView({ guide, heroCfg }: { guide: Guide; heroCfg: SlotConfig }) {
  const next = guide.next ? getGuide(guide.next) : undefined;
  return (
    <article className="bg-pub-night">
      <PageHero
        cfg={heroCfg}
        variant="statement"
        eyebrow={`Guía ${guide.n} de ${GUIAS.length} · ${guide.kind}`}
        title={guide.title}
        lead={guide.intro}
      >
        <div className="flex flex-wrap items-center gap-3 max-md:justify-center">
          <Link href="/guias" className={`inline-flex min-h-11 items-center rounded-lg border-2 border-white/40 bg-white/10 px-5 text-sm font-bold backdrop-blur-md transition hover:bg-white hover:text-pub-night ${focus}`}>
            ← Todas las guías
          </Link>
          <p className="inline-flex items-center gap-1.5 rounded-full border border-pub-line-dark bg-pub-night/60 px-4 py-2 text-sm text-pub-on-night backdrop-blur">
            <Clock className="size-4" aria-hidden="true" /> {guide.minutes} minutos
          </p>
        </div>
      </PageHero>

      <div className="relative z-10 mx-auto max-w-3xl space-y-14 px-4 py-12 sm:px-6">
        {guide.needs && (
          <section aria-labelledby="needs">
            <h2 id="needs" className="font-pub-serif text-2xl font-semibold text-pub-on-night sm:text-3xl">{guide.needs.title}</h2>
            <ul className="mt-5 grid gap-3 sm:grid-cols-2">
              {guide.needs.items.map((i) => (
                <li key={i.t} className="flex gap-3 rounded-xl border border-pub-line-dark bg-pub-night-2 p-4">
                  <Check className="mt-0.5 size-5 shrink-0 text-pub-lime" aria-hidden="true" />
                  <span>
                    <span className="block font-medium text-pub-on-night">{i.t}</span>
                    {i.d && <span className="block text-sm text-pub-on-night-dim">{i.d}</span>}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}

        {guide.steps && (
          <section aria-labelledby="pasos">
            <H2>
              <span id="pasos">Paso a paso</span>
            </H2>
            <ol className="mt-8 space-y-8">
              {guide.steps.map((s, i) => (
                <li key={s.title} className="rounded-2xl border border-pub-line-dark bg-gradient-to-br from-pub-night-2 to-pub-night p-5 shadow-lg shadow-black/20 sm:p-6">
                  <div className="flex items-start gap-4">
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-pub-lime font-semibold text-pub-night">{i + 1}</span>
                    <h3 className="pt-1.5 text-xl font-semibold leading-snug text-pub-on-night">{s.title}</h3>
                  </div>
                  <div className="mt-4 space-y-3 leading-relaxed text-pub-on-night-dim sm:pl-14">
                    {s.body.map((p) => (
                      <p key={p}>{p}</p>
                    ))}
                  </div>
                  {s.mock && (
                    <div className="mt-5 sm:pl-14">
                      <GuideMock id={s.mock} />
                    </div>
                  )}
                  {s.callout && (
                    <div className="sm:pl-14">
                      <CalloutBox c={s.callout} />
                    </div>
                  )}
                  {s.link && (
                    <div className="mt-4 sm:pl-14">
                      <a
                        href={s.link.href}
                        {...(s.link.href.startsWith("http") ? { target: "_blank", rel: "noreferrer" } : {})}
                        className={`inline-flex items-center gap-1.5 text-sm font-semibold text-pub-lime underline-offset-4 hover:underline ${focus}`}
                      >
                        {s.link.label} <ArrowRight className="size-4" aria-hidden="true" />
                      </a>
                    </div>
                  )}
                </li>
              ))}
            </ol>
          </section>
        )}

        {guide.sections?.map((s) => (
          <section key={s.title}>
            <H2>{s.title}</H2>
            <div className="mt-4 space-y-3 text-lg leading-relaxed text-pub-on-night-dim">
              {s.paragraphs?.map((p) => <p key={p}>{p}</p>)}
              {s.bullets && (
                <ul className="space-y-2">
                  {s.bullets.map((b) => (
                    <li key={b} className="flex gap-3">
                      <Check className="mt-1.5 size-4 shrink-0 text-pub-lime" aria-hidden="true" />
                      <span>{b}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>
        ))}

        {guide.mistakes && (
          <section aria-labelledby="errores">
            <h2 id="errores" className="font-pub-serif text-2xl font-semibold text-pub-on-night sm:text-3xl">Errores frecuentes</h2>
            <ul className="mt-5 space-y-3">
              {guide.mistakes.map((m) => (
                <li key={m.bad} className="grid gap-2 sm:grid-cols-2">
                  <p className="flex gap-3 rounded-xl border border-red-400/40 bg-red-500/10 p-3 text-sm text-pub-on-night">
                    <X className="mt-0.5 size-4 shrink-0 text-red-400" aria-hidden="true" />
                    <span><span className="block text-xs font-semibold uppercase text-red-300">Evitá</span>{m.bad}</span>
                  </p>
                  <p className="flex gap-3 rounded-xl border border-pub-lime/40 bg-pub-lime/10 p-3 text-sm text-pub-on-night">
                    <Check className="mt-0.5 size-4 shrink-0 text-pub-lime" aria-hidden="true" />
                    <span><span className="block text-xs font-semibold uppercase text-pub-lime">Hacelo así</span>{m.good}</span>
                  </p>
                </li>
              ))}
            </ul>
          </section>
        )}

        {guide.problems && (
          <section aria-labelledby="problemas">
            <h2 id="problemas" className="font-pub-serif text-2xl font-semibold text-pub-on-night sm:text-3xl">Problemas frecuentes</h2>
            <div className="mt-5">
              <ProblemsAccordion items={guide.problems} />
            </div>
          </section>
        )}

        {guide.checklist && (
          <section aria-labelledby="checklist">
            <h2 id="checklist" className="font-pub-serif text-2xl font-semibold text-pub-on-night sm:text-3xl">Checklist final</h2>
            <InteractiveChecklist id={guide.slug} items={guide.checklist} />
          </section>
        )}

        {guide.links && (
          <section>
            <ul className="space-y-2">
              {guide.links.map((l) => (
                <li key={l.href}>
                  <a href={l.href} target="_blank" rel="noreferrer" className={`inline-flex items-center gap-1.5 font-medium text-pub-lime underline-offset-4 hover:underline ${focus}`}>
                    {l.label} <ArrowRight className="size-4" aria-hidden="true" />
                  </a>
                </li>
              ))}
            </ul>
          </section>
        )}

        <p className="rounded-xl border border-pub-line-dark p-4 text-center text-sm leading-relaxed text-pub-on-night-dim">
          Esta guía es informativa y no reemplaza la consulta médica ni el asesoramiento legal. Los sitios oficiales pueden cambiar
          sus pantallas: si algo no coincide, escribinos y te ayudamos.
        </p>

        <nav aria-label="Siguiente" className="flex flex-col items-center gap-4 text-center">
          {next && (
            <Link
              href={`/guias/${next.slug}`}
              className={`group inline-flex flex-col items-center gap-1 rounded-2xl border border-pub-line-dark bg-pub-night-2 px-6 py-4 transition hover:-translate-y-0.5 hover:border-pub-lime ${focus}`}
            >
              <span className="text-xs font-semibold uppercase tracking-wide text-pub-lime">Siguiente guía</span>
              <span className="font-semibold text-pub-on-night">{next.title}</span>
            </Link>
          )}
          <Link
            href="/asociarme"
            className={`inline-flex min-h-12 items-center justify-center rounded-md bg-pub-lime px-6 text-base font-semibold text-pub-night hover:brightness-95 ${focus}`}
          >
            Quiero asociarme
          </Link>
        </nav>
      </div>
    </article>
  );
}
