"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Loader2, Pencil, Trash2 } from "lucide-react";
import { deleteMember } from "@/app/admin/socios/actions";

export function MemberActions({
  memberId,
  name,
  redirectTo,
  showEdit = true,
}: {
  memberId: string;
  name: string;
  redirectTo?: string;
  showEdit?: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function confirm() {
    setError(null);
    start(async () => {
      const res = await deleteMember(memberId);
      if (res.ok) {
        setOpen(false);
        if (redirectTo) router.push(redirectTo);
        else router.refresh();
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
      <div className="flex items-center gap-2">
        {showEdit && (
          <Link
            href={`/admin/socios/${memberId}`}
            className="inline-flex items-center gap-1 rounded-md border border-neutral-300 px-2 py-1 text-xs hover:bg-neutral-100"
          >
            <Pencil className="size-3" /> Editar
          </Link>
        )}
        <button
          type="button"
          onClick={() => {
            setError(null);
            setOpen(true);
          }}
          className="inline-flex items-center gap-1 rounded-md border border-red-200 px-2 py-1 text-xs text-red-700 hover:bg-red-50"
        >
          <Trash2 className="size-3" /> Eliminar
        </button>
      </div>
      {open && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 p-4"
          onClick={(e) => e.target === e.currentTarget && !pending && setOpen(false)}
        >
          <div
            role="alertdialog"
            aria-modal="true"
            className="mt-24 w-full max-w-sm space-y-4 rounded-lg bg-white p-5 shadow-xl"
          >
            <h2 className="text-base font-semibold">Eliminar a {name}</h2>
            <p className="text-sm text-neutral-600">
              Esta acción es permanente. Si el socio tiene historial, no se podrá borrar.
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
                onClick={() => setOpen(false)}
                className="rounded-md border border-neutral-300 px-3 py-2 text-sm hover:bg-neutral-100"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={pending}
                onClick={confirm}
                className="flex items-center gap-2 rounded-md bg-red-700 px-3 py-2 text-sm font-medium text-white hover:bg-red-800 disabled:opacity-40"
              >
                {pending && <Loader2 className="size-4 animate-spin" />}
                Eliminar
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
