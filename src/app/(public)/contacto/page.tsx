import type { Metadata } from "next";
import { getPublicContact } from "@/lib/org/public-contact";
import { getLandingMedia } from "@/lib/landing/public-media";
import { PageHero } from "@/components/publico/landing/page-hero";
import { ContactSection } from "@/components/publico/landing/contact-section";

export const metadata: Metadata = {
  title: "Contacto",
  description: "Dejanos tus datos y una consulta, y te escribimos o te llamamos para orientarte. No te compromete a nada.",
};

export default async function ContactoPage() {
  const [media, contact] = await Promise.all([getLandingMedia(), getPublicContact()]);
  return (
    <div className="flex-1 bg-pub-night text-pub-on-night">
      <PageHero
        cfg={media.contacto}
        eyebrow="Club social de cultivo · ONG"
        title="Contacto"
        lead="Escribinos y te orientamos en tu asociación y en el trámite del REPROCANN."
      />
      <ContactSection cfg={media.contacto} contact={contact} />
    </div>
  );
}
