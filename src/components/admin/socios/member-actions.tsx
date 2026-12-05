"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Pencil, Trash2 } from "lucide-react";
import { deleteMember } from "@/app/admin/socios/actions";
import { HoldToConfirmButton } from "@/components/admin/ui/hold-to-confirm-button";
import { AnimatedModal } from "@/components/admin/ui/animated-modal";

export function MemberActions({
  memberId,
  name,
  redirectTo,
  showEdit = true,
  canDelete = true,
  compact = false,
  block = false,
}: {
  memberId: string;
  name: string;
  redirectTo?: string;
  showEdit?: boolean;
  canDelete?: boolean;
  /** Solo íconos (filas tipo tarjeta). */
  compact?: boolean;
  /** Botón de ancho completo (panel lateral de la ficha). */
  block?: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function confirm(close: (after?: unknown) => void) {
    setError(null);
    start(async () => {
      const res = await deleteMember(memberId);
      if (res.ok) {
        close(() => {
          if (redirectTo) router.push(redirectTo);
          else router.refresh();
        });
      } else {
        setError(
          res.error === "con_historial"
            ? "Este socio tiene dispensas, pagos o movimientos. Marcalo como inactivo para conservar el historial."
            : "No pudimos eliminar. Probá de nuevo.",
        );
      }
    });
  }

  return (
    <>
      <div className={block ? "w-full" : "flex items-center gap-2"}>
        {showEdit && (
          <Link
            href={`/admin/socios/${memberId}?tab=editar`}
            aria-label={`Editar a ${name}`}
            className={compact ? "rounded-lg p-2 text-neutral-500 transition-colors hover:bg-neutral-100 hover:text-neutral-900" : "inline-flex items-center gap-1 rounded-md border border-neutral-300 px-2 py-1 text-xs hover:bg-neutral-100"}
          >
            <Pencil className={compact ? "size-4" : "size-3"} /> {!compact && "Editar"}
          </Link>
        )}
        {canDelete && (
        <button
            type="button"
            onClick={() => {
              setError(null);
              setOpen(true);
            }}
            aria-label={`Eliminar a ${name}`}
            className={block ? "inline-flex w-full items-center justify-center gap-2 rounded-xl border border-red-200 px-3 py-2 text-sm text-red-700 transition hover:bg-red-50" : compact ? "rounded-lg p-2 text-neutral-500 transition-colors hover:bg-red-50 hover:text-red-700" : "inline-flex items-center gap-1 rounded-md border border-red-200 px-2 py-1 text-xs text-red-700 hover:bg-red-50"}
          >
            <Trash2 className={compact || block ? "size-4" : "size-3"} /> {!compact && "Eliminar"}
          </button>
        )}
      </div>
      {open && (
        <AnimatedModal onClose={() => setOpen(false)} label={`Eliminar a ${name}`} role="alertdialog" busy={pending}>
          {(close) => (
          <div className="space-y-4 p-5">
            <h2 className="text-base font-semibold">Eliminar a {name}</h2>
            <p className="text-sm text-neutral-600">
              Esta acción es permanente. Para confirmar, mantené apretado el botón “Eliminar socio” durante 3 segundos. Si el socio tiene historial, no se podrá borrar.
            </p>
            {error && (
              <p role="alert" className="text-sm text-red-600">
                {error}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={pending}
                onClick={close}
                className="rounded-md border border-neutral-300 px-3 py-2 text-sm hover:bg-neutral-100"
              >
                Cancelar
              </button>
              <HoldToConfirmButton
                label="Eliminar socio"
                pending={pending}
                onConfirm={() => confirm(close)}
              />
            </div>
          </div>
          )}
        </AnimatedModal>
      )}
    </>
  );
}
