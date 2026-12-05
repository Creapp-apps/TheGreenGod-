import { Bricolage_Grotesque, Oswald, Public_Sans } from "next/font/google";
import { CopyEditor } from "@/components/admin/ajustes/copy-editor";
import { getBranding } from "@/lib/brand/branding";
import { metaName } from "@/lib/brand/metadata";
import { mergeCopy } from "@/lib/site-copy/copy";
import { getCopyOverrides } from "./actions";

export const dynamic = "force-dynamic";

// Las mismas tipografías del sitio, para que la vista previa se vea como el sitio real.
const condensed = Oswald({ subsets: ["latin"], weight: ["500", "600"], variable: "--font-oswald", display: "swap" });
const display = Bricolage_Grotesque({ subsets: ["latin"], variable: "--font-bricolage", display: "swap" });
const sans = Public_Sans({ subsets: ["latin"], variable: "--font-public-sans", display: "swap" });

export default async function TextosPage() {
  const merged = mergeCopy(await getCopyOverrides());
  const brandName = metaName(await getBranding());
  return (
    <div className={`${display.variable} ${condensed.variable} ${sans.variable} space-y-4`}>
      <div>
        <h2 className="text-base font-semibold">Textos del sitio</h2>
        <p className="text-sm text-neutral-500">
          Cambiá los textos de cada sección de tu sitio público y mirá cómo quedan antes de guardar. Todo lo que no
          cambies se queda como está. Lo que va entre *asteriscos* se muestra en verde.
        </p>
      </div>
      <CopyEditor initialValues={merged.v} initialFaq={merged.faq} brandName={brandName} />
    </div>
  );
}
