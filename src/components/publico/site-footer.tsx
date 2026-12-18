import Link from "next/link";
import { getPublicContact } from "@/lib/org/public-contact";
import { getSiteCopy } from "@/lib/site-copy/public";
import { getBranding } from "@/lib/brand/branding";
import { brandIdentity } from "@/lib/brand/identity";
import { AvisoLegal } from "@/components/legal/aviso-legal";
import { SelloReprocann } from "@/components/legal/sello-reprocann";

const link =
  "rounded-sm underline-offset-4 hover:underline hover:text-pub-on-night focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pub-lime";

export async function SiteFooter() {
  const [contact, { v: c }] = await Promise.all([getPublicContact(), getSiteCopy()]);
  const brand = brandIdentity(await getBranding());
  const hasContact = Boolean(contact.email || contact.phone || contact.address);

  return (
    <footer className="bg-pub-night text-pub-on-night">
      <div
        className={`mx-auto grid max-w-6xl gap-10 px-4 py-12 text-center sm:px-6 md:text-left ${
          hasContact ? "md:grid-cols-[1.3fr_1fr_1fr]" : "md:grid-cols-[1.6fr_1fr]"
        }`}
      >
        <div className="space-y-4">
          <Link href="/" aria-label={`${brand.name}, inicio`} className="inline-block rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pub-lime">
            {brand.wordmarkUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={brand.wordmarkUrl} alt={brand.name} className="mx-auto h-14 w-auto object-contain md:mx-0" />
            ) : (
              <span className="mx-auto block font-pub-serif text-2xl font-semibold text-pub-on-night md:mx-0">{brand.name}</span>
            )}
          </Link>
          <p className="mx-auto max-w-sm text-sm leading-relaxed text-pub-on-night-dim md:mx-0">
            {c["footer.about"]}
          </p>
        </div>

        <nav aria-label="Secciones" className="text-sm">
          <h2 className="mb-3 font-semibold">Secciones</h2>
          <ul className="space-y-2 text-pub-on-night-dim">
            <li><Link href="/guias" className={link}>Guías</Link></li>
            <li><Link href="/catalogo" className={link}>Catálogo</Link></li>
            <li><Link href="/asociarme" className={link}>Asociarme al club</Link></li>
            <li><Link href="/turnos" className={link}>Reservar un turno</Link></li>
            <li><Link href="/privacidad" className={link}>Política de privacidad</Link></li>
            <li><Link href="/terminos" className={link}>Términos del servicio</Link></li>
          </ul>
        </nav>

        {hasContact && (
          <div className="text-sm">
            <h2 className="mb-3 font-semibold">Contacto</h2>
            <address className="space-y-2 not-italic text-pub-on-night-dim">
              {contact.email && (
                <p>
                  Correo: <a href={`mailto:${contact.email}`} className={link}>{contact.email}</a>
                </p>
              )}
              {contact.phone && (
                <p>
                  Teléfono: <a href={`tel:${contact.phone.replace(/[^\d+]/g, "")}`} className={link}>{contact.phone}</a>
                </p>
              )}
              {contact.address && <p>Dirección: {contact.address}</p>}
            </address>
          </div>
        )}
      </div>

      <div className="border-t border-pub-line-dark">
        <section aria-label="Aviso legal" className="mx-auto max-w-6xl space-y-4 px-4 py-8 sm:px-6">
          <SelloReprocann registro={contact.reprocann} />
          <div className="grid gap-3 md:grid-cols-2">
            <AvisoLegal nivel="pie" destacado className="text-sm" />
            <AvisoLegal nivel="aporte" className="text-sm" />
          </div>
        </section>
      </div>

      <div className="border-t border-pub-line-dark">
        <div className="mx-auto max-w-6xl space-y-2 px-4 py-4 text-center text-xs leading-relaxed text-pub-on-night-dim sm:px-6 md:text-left">
          <p>
            {[
              `© ${new Date().getFullYear()} ${brand.name}`,
              contact.legalName,
              contact.address,
              contact.cuit && `CUIT ${contact.cuit}`,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
          <p>{c["footer.legal"]}</p>
        </div>
      </div>
    </footer>
  );
}
