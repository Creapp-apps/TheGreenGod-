"use client";

import { useActionState } from "react";
import { requestSupportGrantAction, revokeSupportGrantPanelAction } from "@/app/plataforma/(panel)/ong/[id]/soporte/actions";
import { Button, Field, inputCls, Notice } from "./ui";

export function RequestGrantForm({ tenantId }: { tenantId: string }) {
  const [state, action, pending] = useActionState(requestSupportGrantAction, undefined);
  return (
    <form action={action} className="grid gap-2">
      <input type="hidden" name="tenantId" value={tenantId} />
      <Field label="Motivo (obligatorio, la ONG lo ve)">
        <textarea name="reason" required minLength={10} maxLength={500} rows={2} className={`${inputCls} py-2`} />
      </Field>
      <Field label="Duración">
        <select name="minutes" defaultValue="30" className={inputCls}>
          <option value="15">15 minutos</option>
          <option value="30">30 minutos</option>
          <option value="60">60 minutos</option>
        </select>
      </Field>
      <Notice result={state} />
      <Button type="submit" disabled={pending}>
        Pedir acceso de solo lectura
      </Button>
    </form>
  );
}

export function RevokeGrantForm({ tenantId, grantId }: { tenantId: string; grantId: string }) {
  const [state, action, pending] = useActionState(revokeSupportGrantPanelAction, undefined);
  return (
    <form action={action} className="grid gap-1">
      <input type="hidden" name="tenantId" value={tenantId} />
      <input type="hidden" name="grantId" value={grantId} />
      <Button type="submit" danger disabled={pending}>
        Revocar
      </Button>
      <Notice result={state} />
    </form>
  );
}
