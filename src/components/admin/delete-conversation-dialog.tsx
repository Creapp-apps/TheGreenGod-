"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { Loader2, TriangleAlert } from "lucide-react";
import { deleteConversation } from "@/app/admin/conversation-actions";

// Mismo patrón que DeleteLeadDialog / DeleteAppointmentDialog: alertdialog exclusivo,
// Escape en captura (no cierra lo de atrás) y sin cierre mientras se borra.
export function DeleteConversationDialog({
  conversationId,
  name,
  onClose,
  onDeleted,
}: {
  conversationId: string;
  name: string;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const cancelRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    // Foco en la opción segura al abrir.
    cancelRef.current?.focus();
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      if (!pending) onClose();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose, pending]);

  function confirm() {
    setError(null);
    start(async () => {
      const res = await deleteConversation(conversationId);
      if (res.ok) onDeleted();
      else setError(res.error ?? "No se pudo eliminar el chat.");
    });
  }

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-black/45 p-4"
      onClick={(e) => e.target === e.currentTarget && !pending && onClose()}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="del-conv-title"
        aria-describedby="del-conv-desc"
        className="w-full max-w-md space-y-4 rounded-xl bg-white p-5 shadow-xl"
      >
        <div className="flex items-start gap-3">
          <TriangleAlert className="mt-0.5 size-5 shrink-0 text-red-600" aria-hidden="true" />
          <div>
            <h2 id="del-conv-title" className="text-base font-semibold">
              Eliminar el chat con {name}
            </h2>
            <p className="mt-1 text-sm text-neutral-600">
              Esta acción es permanente y no se puede deshacer.
            </p>
          </div>
        </div>
        <div
          id="del-conv-desc"
          className="space-y-1 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-900"
        >
          <p>Se eliminan la conversación y todos sus mensajes.</p>
          <p>El lead, el contacto y el socio (si existen) no se eliminan.</p>
          <p>Si la persona vuelve a escribir, arranca una conversación nueva desde cero.</p>
        </div>
        {error && (
          <p role="alert" className="text-sm text-red-600">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <button
            ref={cancelRef}
            type="button"
            onClick={onClose}
            disabled={pending}
            className="rounded-md border border-neutral-300 px-3 py-2 text-sm hover:bg-neutral-100 disabled:opacity-50"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={confirm}
            disabled={pending}
            className="flex items-center gap-2 rounded-md bg-red-700 px-3 py-2 text-sm font-medium text-white hover:bg-red-800 disabled:opacity-60"
          >
            {pending && <Loader2 className="size-4 animate-spin" aria-hidden="true" />}
            Eliminar definitivamente
          </button>
        </div>
      </div>
    </div>
  );
}
