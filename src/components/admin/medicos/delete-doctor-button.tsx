"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Trash2 } from "lucide-react";
import { DeleteDoctorDialog } from "./delete-doctor-dialog";

export function DeleteDoctorButton({ id, name }: { id: string; name: string }) {
  const [open, setOpen] = useState(false);
  const router = useRouter();
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex items-center gap-2 rounded-md border border-red-200 px-3 py-1.5 text-sm text-red-700 hover:bg-red-50"
      >
        <Trash2 className="size-4" />
        Eliminar
      </button>
      {open && (
        <DeleteDoctorDialog
          doctorId={id}
          doctorName={name}
          onClose={() => setOpen(false)}
          onDeleted={() => router.replace("/admin/medicos")}
        />
      )}
    </>
  );
}
