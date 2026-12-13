"use client";

import { AnimatedModal } from "@/components/admin/ui/animated-modal";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, X } from "lucide-react";
import { MemberForm } from "@/components/admin/socios/member-form";
import type { MemberFormInput } from "@/components/admin/socios/member-schema";
import {
  convertLeadToMember,
  getConvertPrefill,
} from "@/app/admin/socios/convert-actions";
import type { MemberInput } from "@/app/admin/socios/actions";

export function ConvertDialog({
  leadId,
  onClose,
  onDone,
}: {
  leadId: string;
  onClose: () => void;
  /** Si viene, se llama al convertir en vez de ir a la ficha del socio (el tablero de incorporación se queda donde está). */
  onDone?: (memberId: string) => void;
}) {
  const router = useRouter();
  const [defaults, setDefaults] = useState<Partial<MemberFormInput> | null>(null);

  useEffect(() => {
    let alive = true;
    getConvertPrefill(leadId).then((p) => {
      if (!alive) return;
      const [first = "", ...rest] = (p.display_name ?? "").trim().split(/\s+/);
      setDefaults({
        first_name: first,
        last_name: rest.join(" "),
        display_name: p.display_name ?? "",
        phone: p.phone ?? "",
        email: p.email ?? "",
        dni: p.dni ?? "",
        birth_date: p.birth_date,
        address: p.address,
        province: p.province,
        legajo: p.legajo,
      });
    });
    return () => {
      alive = false;
    };
  }, [leadId]);

  async function onSubmit(values: MemberInput) {
    const res = await convertLeadToMember(leadId, values);
    if (res.ok && res.memberId) {
      if (onDone) onDone(res.memberId);
      else router.push(`/admin/socios/${res.memberId}`);
      return { ok: true };
    }
    return { ok: false, error: res.error };
  }

  return (
    <AnimatedModal onClose={onClose} label="Convertir a socio" maxWidth="max-w-2xl">
      {(close) => (
        <div className="p-6">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-lg font-semibold">Convertir a socio</h2>
            <button type="button" onClick={close} aria-label="Cerrar" className="rounded-md p-1 hover:bg-neutral-100">
              <X className="size-4" />
            </button>
          </div>
          {defaults ? (
            <MemberForm mode="conversion" defaultValues={defaults} onSubmit={onSubmit} />
          ) : (
            <div className="flex justify-center py-8">
              <Loader2 className="size-5 animate-spin text-neutral-400" />
            </div>
          )}
        </div>
      )}
    </AnimatedModal>
  );
}
