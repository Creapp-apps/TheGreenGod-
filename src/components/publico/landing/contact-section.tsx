import { Mail, MapPin, Phone } from "lucide-react";
import { LeadForm } from "@/components/publico/lead-form";
import { FocalImage } from "@/components/publico/landing/focal-image";
import { ScrollReveal } from "@/components/publico/landing/scroll-reveal";
import type { SlotConfig } from "@/lib/landing/media";
import type { PublicContact } from "@/lib/org/public-contact";
import { parseHighlight, tx } from "@/lib/site-copy/copy";
import { DEFAULT_COPY } from "@/lib/site-copy/schema";

/**
 * Contacto: foto de fondo (slot "contacto") + mensaje a la izquierda y el formulario en un
 * panel con borde de luz a la derecha. Se usa en la home (#contacto) y en /contacto.
 */
export function ContactSection({
  cfg,
  contact,
  headingLevel = "h2",
  copy = DEFAULT_COPY,
}: {
  cfg: SlotConfig;
  contact?: PublicContact;
  headingLevel?: "h1" | "h2";
  copy?: Record<string, string>;
}) {
  const H = headingLevel;
  const rows = [
    { icon: Mail, v: contact?.email, href: contact?.email ? `mailto:${contact.email}` : undefined },
    { icon: Phone, v: contact?.phone, href: contact?.phone ? `tel:${contact.phone.replace(/\s+/g, "")}` : undefined },
    { icon: MapPin, v: contact?.address, href: undefined },
  ].filter((r) => r.v);

  return (
    <section id="contacto" aria-labelledby="contacto-t" className="relative isolate scroll-mt-24 overflow-hidden bg-pub-night py-[14vh] text-pub-on-night">
      <FocalImage src={cfg.src} cfg={cfg} />
      <div className="absolute inset-0 bg-pub-night" style={{ opacity: cfg.overlay }} />
      <div className="absolute inset-0 bg-gradient-to-b from-pub-night via-transparent to-pub-night" />
      <ScrollReveal className="relative z-10 mx-auto grid max-w-[1400px] items-center gap-12 px-5 sm:px-[4.5vw] md:grid-cols-[1.05fr_1fr] md:gap-16" y={60}>
        <div data-rv className="max-md:text-center">
          <p className="inline-flex h-[22px] items-center rounded-[3px] bg-pub-lime px-2.5 font-mono text-[10.5px] uppercase tracking-[.16em] text-pub-night">{tx(copy, "contact.badge")}</p>
          <H id="contacto-t" className="mt-5 font-pub-serif text-[clamp(38px,5.6vw,92px)] font-bold leading-[.95] tracking-[-.04em]">
            {parseHighlight(tx(copy, "contact.title")).map((p, i) => (p.hl ? <span key={i} className="text-pub-lime">{p.text}</span> : <span key={i}>{p.text}</span>))}
          </H>
          <p className="mt-6 max-w-[44ch] text-lg leading-relaxed text-pub-on-night/85 max-md:mx-auto">
            {tx(copy, "contact.text")}
          </p>
          {rows.length > 0 && (
            <ul className="mt-8 space-y-3 max-md:mx-auto max-md:w-fit">
              {rows.map((r, i) => (
                <li key={i} className="flex items-center gap-3 text-left">
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-full border border-pub-line-dark bg-pub-night-2 text-pub-lime">
                    <r.icon className="size-4" aria-hidden="true" />
                  </span>
                  {r.href ? (
                    <a href={r.href} className="font-medium hover:text-pub-lime focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pub-lime">{r.v}</a>
                  ) : (
                    <span className="font-medium">{r.v}</span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
        <div data-rv className="relative overflow-hidden rounded-3xl p-[2px]">
          <div
            aria-hidden
            className="cta-anim absolute left-1/2 top-1/2 aspect-square w-[220%] -translate-x-1/2 -translate-y-1/2"
            style={{ background: "conic-gradient(from 0deg, transparent 0 60%, var(--color-pub-lime) 82%, transparent 100%)", animation: "cta-spin 6s linear infinite" }}
          />
          <div className="relative rounded-[calc(1.5rem-2px)] bg-pub-night/90 p-6 backdrop-blur-xl sm:p-9">
            <LeadForm />
          </div>
        </div>
      </ScrollReveal>
    </section>
  );
}
