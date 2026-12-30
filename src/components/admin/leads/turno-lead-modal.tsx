"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { getLeadTurno } from "@/app/admin/leads-lista/actions";
import { VerifyDialog, type VerifyItem } from "@/components/admin/turnos/verify-request-card";
import { LeadDrawer } from "./lead-drawer";

/**
 * Lead que viene de una reserva de turno web: se muestra el turno (paciente, horario, comprobante y ficha) en vez del
 * legajo de asociación. Si no hay turno vigente o no se puede ver, cae al detalle normal del lead.
 */
export function TurnoLeadModal({ leadId, onClose, onDeleted, isAdmin }: { leadId: string; onClose: () => void; onDeleted: (id: string) => void; isAdmin: boolean }) {
  const [state, setState] = useState<{ kind: "loading" } | { kind: "turno"; item: VerifyItem } | { kind: "lead" }>({ kind: "loading" });

  useEffect(() => {
    let alive = true;
    getLeadTurno(leadId)
      .then((t) => {
        if (!alive) return;
        setState(t ? { kind: "turno", item: { appointment: t.appointment, patient: t.patient, whenLabel: t.whenLabel, code: t.code, href: "/admin/turnos" } } : { kind: "lead" });
      })
      .catch(() => alive && setState({ kind: "lead" }));
    return () => {
      alive = false;
    };
  }, [leadId]);

  if (state.kind === "loading") return null;
  if (state.kind === "lead") return <LeadDrawer leadId={leadId} onClose={onClose} onDeleted={onDeleted} isAdmin={isAdmin} />;
  return createPortal(<VerifyDialog item={state.item} onClose={onClose} />, document.body);
}
