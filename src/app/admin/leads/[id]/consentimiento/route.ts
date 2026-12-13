import { requirePermission } from "@/lib/auth/roles";
import { getTenantDb } from "@/lib/tenant/db";
import { getTenantStorage } from "@/lib/tenant/storage";
import { CONSENT_FILE_RE } from "@/lib/publico/schemas";

// Consentimiento informado que subió la persona en el formulario de asociación. Solo staff de la bandeja.
//   GET /admin/leads/:id/consentimiento  -> redirige a una URL firmada de 5 minutos (la ONG sale de la sesión).
export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { tenantId } = await requirePermission("bandeja");
  const { id } = await params;
  if (!UUID.test(id)) return new Response("Not found", { status: 404 });
  const { data } = await getTenantDb(tenantId).from("leads").select("consentimiento_doc" as never).eq("id", id).maybeSingle();
  const doc = (data as { consentimiento_doc?: { file?: unknown } | null } | null)?.consentimiento_doc;
  if (!doc || typeof doc.file !== "string" || !CONSENT_FILE_RE.test(doc.file)) return new Response("Not found", { status: 404 });
  try {
    const url = await getTenantStorage(tenantId).signedUrl("org-documents", `${tenantId}/consentimientos/${doc.file}`, 300);
    return Response.redirect(url, 302);
  } catch {
    return new Response("No se pudo abrir el documento.", { status: 502 });
  }
}
