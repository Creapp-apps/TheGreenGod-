import Link from "next/link";
import { requireRole } from "@/lib/auth/roles";
import { LandingMediaManager } from "@/components/admin/ajustes/landing-media-manager";
import { getLandingMediaAdmin, listLandingImages, resetLandingSlot, saveLandingSlot, uploadLandingImage } from "./actions";

export const dynamic = "force-dynamic";

export default async function ImagenesPage() {
  await requireRole("admin");
  const [media, library] = await Promise.all([getLandingMediaAdmin(), listLandingImages()]);

  return (
    <div className="max-w-6xl space-y-4">
      <div>
        <nav aria-label="Ajustes" className="mb-3 flex gap-1 text-sm">
          <Link href="/admin/ajustes" className="rounded-md px-3 py-1.5 text-neutral-600 hover:bg-neutral-100">
            Organización
          </Link>
          <span aria-current="page" className="rounded-md bg-neutral-900 px-3 py-1.5 font-medium text-white">
            Imágenes del sitio
          </span>
        </nav>
        <h1 className="text-lg font-semibold">Imágenes del sitio</h1>
        <p className="text-sm text-neutral-500">
          Elegí la foto de cada sección de la portada, encuadrala y ajustá cuánto se oscurece para que el texto siempre se lea.
          Los cambios se ven en el sitio apenas guardás.
        </p>
      </div>
      <LandingMediaManager
        initial={media}
        library={library}
        actions={{ save: saveLandingSlot, reset: resetLandingSlot, upload: uploadLandingImage }}
      />
    </div>
  );
}
