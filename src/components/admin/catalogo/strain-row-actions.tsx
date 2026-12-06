"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Eye, EyeOff, Pencil, Trash2 } from "lucide-react";
import { deleteStrain, setStrainPublished } from "@/app/admin/catalogo/actions";
import { ConfirmModal } from "@/components/admin/ui/confirm-modal";

export function StrainRowActions({ id, name, published, isAdmin }: { id: string; name: string; published: boolean; isAdmin: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const btn = "inline-flex items-center gap-1 rounded-md border border-neutral-300 px-2.5 py-1 text-xs hover:bg-neutral-100 disabled:opacity-50";

  return (
    <div className="flex flex-wrap items-center gap-2">
      <button
        type="button"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const r = await setStrainPublished(id, !published);
            if (r.ok) router.refresh();
            else setError("No se pudo cambiar.");
          })
        }
        className={btn}
      >
        {published ? <EyeOff className="size-3" /> : <Eye className="size-3" />}
        {published ? "Ocultar" : "Publicar"}
      </button>
      <Link href={`/admin/catalogo/${id}`} className={btn}>
        <Pencil className="size-3" /> Editar
      </Link>
      {isAdmin && (
        <>
          <button type="button" onClick={() => setConfirming(true)} className="inline-flex items-center gap-1 rounded-md border border-red-200 px-2.5 py-1 text-xs text-red-700 hover:bg-red-50">
            <Trash2 className="size-3" /> Eliminar
          </button>
          <ConfirmModal
            open={confirming}
            title="¿Eliminar genética?"
            message={
              <>
                Vas a eliminar <strong>{name}</strong> y su foto. Esta acción no se puede deshacer.
              </>
            }
            pending={pending}
            onClose={() => setConfirming(false)}
            onConfirm={() =>
              start(async () => {
                const r = await deleteStrain(id);
                if (r.ok) router.refresh();
                else setError("No se pudo eliminar.");
                setConfirming(false);
              })
            }
          />
        </>
      )}
      {error && <span role="alert" className="text-xs text-red-600">{error}</span>}
    </div>
  );
}
