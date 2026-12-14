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
import { armarLegajo } from "@/app/admin/incorporacion/legajo-actions";
import type { MemberInput } from "@/app/admin/socios/actions";

export function ConvertDialog({
  leadId,
  cardId,
  onClose,
  onDone,
}: {
  leadId: string;
  /** Con tarjeta de incorporación, el diálogo arma el legajo previo al alta (la persona queda «en legajo», no socia). */
  cardId?: string;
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
    const res = cardId ? await armarLegajo(cardId, values) : await convertLeadToMember(leadId, values);
    if (res.ok && res.memberId) {
      if (onDone) onDone(res.memberId);
      else router.push(`/admin/socios/${res.memberId}`);
      return { ok: true };
    }
    return { ok: false, error: res.error };
  }

  const title = cardId ? "Armar legajo" : "Convertir a socio";
  return (
    <AnimatedModal onClose={onClose} label={title} maxWidth="max-w-2xl">
      {(close) => (
        <div className="p-6">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-lg font-semibold">{title}</h2>
            <button type="button" onClick={close} aria-label="Cerrar" className="rounded-md p-1 hover:bg-neutral-100">
              <X className="size-4" />
            </button>
          </div>
          {defaults ? (
            <MemberForm mode="conversion" defaultValues={defaults} onSubmit={onSubmit} submitLabel={cardId ? "Guardar y armar legajo" : undefined} />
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
