import { requirePermission } from "@/lib/auth/roles";
import { getIntegration } from "@/lib/integrations/service";
import { getTenantSiteBase } from "@/lib/platform/tenants";
import { getUsageSummary, type UsageMetric } from "@/lib/usage/usage";
import { IntegracionesForm, type IntegrationesInitial } from "@/components/admin/ajustes/integraciones-form";

export const dynamic = "force-dynamic";

const USAGE_LABEL: Record<UsageMetric, string> = {
  messages_in: "Mensajes recibidos",
  messages_out: "Mensajes enviados",
  nlu_calls: "Interpretaciones del asistente",
};

export default async function IntegracionesPage() {
  // El permiso primero; la ONG sale de la sesión verificada.
  const { tenantId } = await requirePermission("integraciones");
  const [row, base, usage] = await Promise.all([
    getIntegration(tenantId, "meta"),
    getTenantSiteBase(tenantId),
    getUsageSummary(tenantId).catch(() => []),
  ]);

  const ids = row?.publicIdentifiers ?? {};
  // Solo últimos 4: los valores completos no salen del servidor.
  const hints: IntegrationesInitial["secretHints"] = {};
  for (const k of ["appSecret", "verifyToken", "graphToken"] as const) if (row?.secretHints[k]) hints[k] = row.secretHints[k];

  const initial: IntegrationesInitial = {
    status: row?.status ?? "none",
    lastOkAt: row?.lastOkAt ?? null,
    lastErrorAt: row?.lastErrorAt ?? null,
    secretHints: hints,
    identifiers: {
      phoneNumberId: ids.phone_number_id ?? "",
      igUserId: ids.ig_user_id ?? "",
      pageId: ids.page_id ?? "",
      wabaId: ids.waba_id ?? "",
      chatNumber: ids.chat_number ?? "",
    },
    hasIntegration: row !== null,
    webhookUrl: row && base ? `${base}/api/webhooks/meta/${row.webhookKey}` : null,
    usage: usage.map((u) => ({ label: USAGE_LABEL[u.metric], monthTotal: u.monthTotal, limit: u.limit })),
  };

  return (
    <div className="max-w-3xl space-y-4">
      <div>
        <h2 className="text-base font-semibold">Integraciones</h2>
        <p className="text-sm text-neutral-500">
          Conectá la cuenta de Meta de tu organización para que el asistente atienda WhatsApp e Instagram. Las credenciales se guardan cifradas.
        </p>
      </div>
      <IntegracionesForm initial={initial} />
    </div>
  );
}
