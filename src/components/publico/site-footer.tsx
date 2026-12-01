import Image from "next/image";
import Link from "next/link";
import { getPublicContact } from "@/lib/org/public-contact";

const link =
  "rounded-sm underline-offset-4 hover:underline hover:text-pub-on-night focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pub-lime";

export async function SiteFooter() {
  const contact = await getPublicContact();
  const hasContact = Boolean(contact.email || contact.phone || contact.address);

  return (
    <footer className="bg-pub-night text-pub-on-night">
      <div
        className={`mx-auto grid max-w-6xl gap-10 px-4 py-12 text-center sm:px-6 md:text-left ${
          hasContact ? "md:grid-cols-[1.3fr_1fr_1fr]" : "md:grid-cols-[1.6fr_1fr]"
        }`}
      >
        <div className="space-y-4">
          <Link href="/" aria-label="The Green God, inicio" className="inline-block rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pub-lime">
            <Image src="/logo-letras.png" alt="The Green God" width={1223} height={388} className="mx-auto h-14 w-auto md:mx-0" />
          </Link>
          <p className="mx-auto max-w-sm text-sm leading-relaxed text-pub-on-night-dim md:mx-0">
            Club social de cultivo y ONG de la salud. Te acompañamos en tu asociación y en el
            trámite del REPROCANN, dentro del marco de la Ley 27.350.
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
        <p className="mx-auto max-w-6xl px-4 py-4 text-center text-xs leading-relaxed text-pub-on-night-dim sm:px-6 md:text-left">
          Tus datos personales y de salud se tratan con confidencialidad, conforme a la Ley 25.326
          de Protección de Datos Personales. La información de este sitio es orientativa y no
          reemplaza la consulta médica.
        </p>
      </div>
    </footer>
  );
}
