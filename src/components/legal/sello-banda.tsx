import { getPublicContact } from "@/lib/org/public-contact";
import { SelloReprocann } from "./sello-reprocann";

/** Banda del sitio público con el sello REPROCANN (logos oficiales + leyenda + N.º de inscripción de Ajustes). */
export async function SelloBanda() {
  const { reprocann } = await getPublicContact();
  return (
    <section aria-label="Marco legal" className="border-y border-pub-line-dark bg-pub-night px-4 py-6 text-pub-on-night">
      <SelloReprocann registro={reprocann} />
    </section>
  );
}
