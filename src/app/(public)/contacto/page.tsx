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
    </div>
  );
}
