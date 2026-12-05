export const runtime = "nodejs"; // usa node:crypto

import { getIntegrationSecrets } from "@/lib/integrations/service";
import { listActiveTenantIds } from "@/lib/platform/tenants";
import { LEGACY_INTEGRATION_TENANT_ID } from "@/lib/tenant/constants";
import { handleMetaGet, handleMetaPost, toResolvedIntegration } from "@/lib/meta/webhook";

// Cuña legada: la URL sin clave que ya está cargada en el panel de Meta de la primera ONG. Resuelve la integración
// de LEGACY_INTEGRATION_TENANT_ID desde la base (no desde variables de entorno) y delega en el mismo manejador.
async function resolve() {
  // Una ONG legada suspendida/cancelada deja de recibir (404 idéntico al de una clave inexistente).
  if (!(await listActiveTenantIds()).includes(LEGACY_INTEGRATION_TENANT_ID)) return null;
  return toResolvedIntegration(await getIntegrationSecrets(LEGACY_INTEGRATION_TENANT_ID, "meta"));
}

export async function GET(request: Request) {
  return handleMetaGet(request, await resolve());
}

export async function POST(request: Request) {
  return handleMetaPost(request, await resolve());
}
