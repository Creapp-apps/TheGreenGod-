import Link from "next/link";
import { BrandMark } from "./brand-mark";

const link =
  "rounded-sm underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white";

export function SiteFooter() {
  return (
    <footer className="bg-pub-green-800 text-white">
      <div className="mx-auto grid max-w-6xl gap-8 px-4 py-10 sm:px-6 md:grid-cols-[1.3fr_1fr_1fr]">
        <div className="space-y-3">
          <BrandMark inverted className="h-8" />
          <p className="max-w-sm text-sm leading-relaxed text-white/85">
            Acompañamiento en el trámite del REPROCANN y atención médica con turno previo.
          </p>
        </div>

        <nav aria-label="Secciones" className="text-sm">
          <h2 className="mb-3 font-semibold">Secciones</h2>
          <ul className="space-y-2 text-white/85">
            <li><Link href="/tramitar-reprocann" className={link}>Tramitar REPROCANN</Link></li>
            <li><Link href="/turnos" className={link}>Reservar un turno</Link></li>
            <li><Link href="/privacidad" className={link}>Política de privacidad</Link></li>
          </ul>
        </nav>

        <div className="text-sm">
          <h2 className="mb-3 font-semibold">Contacto</h2>
          <address className="space-y-2 not-italic text-white/85">
            <p>Correo: [correo de contacto]</p>
            <p>Teléfono: [teléfono de contacto]</p>
            <p>Dirección: [domicilio]</p>
          </address>
        </div>
      </div>

      <div className="border-t border-white/20">
        <p className="mx-auto max-w-6xl px-4 py-4 text-xs leading-relaxed text-white/80 sm:px-6">
          Tus datos personales y de salud se tratan con confidencialidad, conforme a la Ley 25.326
          de Protección de Datos Personales. La información de este sitio es orientativa y no
          reemplaza la consulta médica.
        </p>
      </div>
    </footer>
  );
}
