import { FaqSection } from "@/components/publico/faq";
import { ImmersiveHome } from "@/components/publico/landing/immersive-home";
import { LandingAlcance } from "@/components/publico/landing/landing-alcance";
import { ContactSection } from "@/components/publico/landing/contact-section";
import { LandingOutro } from "@/components/publico/landing/landing-outro";
import { getPublicContact } from "@/lib/org/public-contact";
import { getLandingMedia } from "@/lib/landing/public-media";
import { getSiteCopy } from "@/lib/site-copy/public";

export default async function LandingPage() {
  const [media, contact, copy] = await Promise.all([getLandingMedia(), getPublicContact(), getSiteCopy()]);
  return (
    <div>
      <ImmersiveHome media={media} copy={copy.v} />
      <LandingAlcance cfg={media.authz} copy={copy.v} />
      <LandingOutro cfg={media.outro} copy={copy.v} />

      <FaqSection copy={copy.v} items={copy.faq} />

      <ContactSection cfg={media.contacto} contact={contact} copy={copy.v} />
    </div>
  );
}
