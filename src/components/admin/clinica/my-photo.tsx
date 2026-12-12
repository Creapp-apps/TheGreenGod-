"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { removeMyPhoto, saveMyPhoto } from "@/app/admin/configuracion/actions";
import { AvatarCropper } from "@/components/admin/medicos/avatar-cropper";
import { SuccessModal } from "@/components/admin/ui/success-modal";
import { clinicaError, ghostBtn, primaryBtn } from "./messages";

/** Foto de perfil del médico: la ve el paciente al elegir con quién atenderse. */
export function MyPhoto({ url, name }: { url: string | null; name: string }) {
  const router = useRouter();
  const [photo, setPhoto] = useState<Blob | null>(null);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  void name;

  return (
    <section className="space-y-3 rounded-2xl border border-neutral-200/70 bg-white p-4 shadow-sm sm:p-5">
      <div>
        <h2 className="text-base font-semibold">Foto de perfil</h2>
        <p className="text-sm text-neutral-500">Es la foto que ve el paciente al elegir profesional: una cara real transmite confianza y transparencia.</p>
      </div>
      <AvatarCropper value={url} onChange={setPhoto} />
      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={pending || !photo}
          className={primaryBtn}
          onClick={() =>
            start(async () => {
              setError(null);
              const fd = new FormData();
              if (photo) fd.append("photo", photo, "foto.webp");
              const res = await saveMyPhoto(fd);
              if (!res.ok) return setError(clinicaError(res.error));
              setPhoto(null);
              setSaved(true);
              router.refresh();
            })
          }
        >
          {pending && <Loader2 className="size-4 animate-spin" aria-hidden="true" />} Guardar foto
        </button>
        {url && (
          <button
            type="button"
            disabled={pending}
            className={ghostBtn}
            onClick={() =>
              start(async () => {
                setError(null);
                const res = await removeMyPhoto();
                if (!res.ok) return setError(clinicaError(res.error));
                router.refresh();
              })
            }
          >
            Quitar foto
          </button>
        )}
      </div>
      <SuccessModal open={saved} onClose={() => setSaved(false)} message="¡Tu foto de perfil ha sido guardada correctamente!" />
    </section>
  );
}
