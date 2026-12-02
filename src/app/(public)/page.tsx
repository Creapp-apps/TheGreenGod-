import { FaqSection } from "@/components/publico/faq";
import { ImmersiveHome } from "@/components/publico/landing/immersive-home";
import { LandingAlcance } from "@/components/publico/landing/landing-alcance";
import { ContactSection } from "@/components/publico/landing/contact-section";
import { LandingOutro } from "@/components/publico/landing/landing-outro";
import { getPublicContact } from "@/lib/org/public-contact";
import { getLandingMedia } from "@/lib/landing/public-media";

export default async function LandingPage() {
  const [media, contact] = await Promise.all([getLandingMedia(), getPublicContact()]);
  return (
    <div>
      <ImmersiveHome media={media} />
      <LandingAlcance cfg={media.authz} />
      <LandingOutro cfg={media.outro} />

      <FaqSection />

      <ContactSection cfg={media.contacto} contact={contact} />
    </div>
  );
}
