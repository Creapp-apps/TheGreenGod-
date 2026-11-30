"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Pencil, Trash2 } from "lucide-react";
import { DeleteDoctorDialog } from "./delete-doctor-dialog";

export function DoctorRowActions({ id, name }: { id: string; name: string }) {
  const [open, setOpen] = useState(false);
  const router = useRouter();
  return (
    <>
      <div className="flex justify-end gap-1">
        <Link
          href={`/admin/medicos/${id}`}
          aria-label={`Editar a ${name}`}
          title="Editar"
          className="rounded-md p-1.5 text-neutral-600 hover:bg-neutral-100"
        >
          <Pencil className="size-4" />
        </Link>
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label={`Eliminar a ${name}`}
          title="Eliminar"
          className="rounded-md p-1.5 text-red-700 hover:bg-red-50"
        >
          <Trash2 className="size-4" />
        </button>
      </div>
      {open && (
        <DeleteDoctorDialog
          doctorId={id}
          doctorName={name}
          onClose={() => setOpen(false)}
          onDeleted={() => {
            setOpen(false);
            router.refresh();
          }}
        />
      )}
    </>
  );
}
