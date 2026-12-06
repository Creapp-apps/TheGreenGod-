import type { Metadata } from "next";
import { getPublicContact } from "@/lib/org/public-contact";
import { getLandingMedia } from "@/lib/landing/public-media";
import { PageHero } from "@/components/publico/landing/page-hero";
import { ContactSection } from "@/components/publico/landing/contact-section";
import { getSiteCopy } from "@/lib/site-copy/public";
import { tx } from "@/lib/site-copy/copy";

export const metadata: Metadata = {
  title: "Contacto",
  description: "Dejanos tus datos y una consulta, y te escribimos o te llamamos para orientarte. No te compromete a nada.",
};

export default async function ContactoPage() {
  const [media, contact, { v: copy }] = await Promise.all([getLandingMedia(), getPublicContact(), getSiteCopy()]);
  return (
    <div className="flex-1 bg-pub-night text-pub-on-night">
      <PageHero
        cfg={media.contacto}
        eyebrow={tx(copy, "contacto.eyebrow")}
        title={tx(copy, "contacto.title")}
        lead={tx(copy, "contacto.lead")}
      />
      <ContactSection cfg={media.contacto} contact={contact} copy={copy} />
      {contact.legalName && (
        <section aria-label="Datos de la asociación" className="mx-auto max-w-6xl px-4 pb-14 text-sm text-pub-on-night-dim sm:px-6">
          <p>
            <strong className="font-semibold text-pub-on-night">{contact.legalName}</strong>
            {contact.cuit && ` · CUIT ${contact.cuit}`}
            {contact.address && ` · ${contact.address}`}
          </p>
        </section>
      )}
    </div>
  );
}
