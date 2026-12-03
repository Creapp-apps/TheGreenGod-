import { requirePermission } from "@/lib/auth/roles";
import { LandingMediaManager } from "@/components/admin/ajustes/landing-media-manager";
import { getLandingMediaAdmin, listLandingImages, resetLandingSlot, saveLandingSlot, uploadLandingImage } from "./actions";

export const dynamic = "force-dynamic";

export default async function ImagenesPage() {
  await requirePermission("ajustes");
  const [media, library] = await Promise.all([getLandingMediaAdmin(), listLandingImages()]);

  return (
    <div className="max-w-6xl space-y-4">
      <div>
        <h2 className="text-base font-semibold">Imágenes del sitio</h2>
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
