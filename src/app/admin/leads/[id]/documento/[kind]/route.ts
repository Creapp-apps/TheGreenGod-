import { requirePermission } from "@/lib/auth/roles";
import { getTenantDb } from "@/lib/tenant/db";
import { getTenantStorage } from "@/lib/tenant/storage";
import { isDocKind, leadDocEntries } from "@/lib/asociacion/documentos";

// Documentos que subió la persona en el enlace de firma (consentimiento, DNI, credencial). Solo staff de la bandeja.
//   GET /admin/leads/:id/documento/:kind  -> redirige a una URL firmada de 5 minutos (la ONG sale de la sesión).
export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(_req: Request, { params }: { params: Promise<{ id: string; kind: string }> }) {
  const { tenantId } = await requirePermission("bandeja");
  const { id, kind } = await params;
  if (!UUID.test(id) || !isDocKind(kind)) return new Response("Not found", { status: 404 });
  const db = getTenantDb(tenantId);
  // `documentos` (migración 0089) puede no existir todavía: sin ella solo está el consentimiento.
  let lead = (await db.from("leads").select("consentimiento_doc,documentos").eq("id", id).maybeSingle()).data as { consentimiento_doc?: unknown; documentos?: unknown } | null;
  if (!lead) lead = (await db.from("leads").select("consentimiento_doc").eq("id", id).maybeSingle()).data as { consentimiento_doc?: unknown } | null;
  const doc = leadDocEntries(lead).find((d) => d.kind === kind);
  if (!doc) return new Response("Not found", { status: 404 });
  try {
    const url = await getTenantStorage(tenantId).signedUrl("org-documents", `${tenantId}/${doc.dir}/${doc.file}`, 300);
    return Response.redirect(url, 302);
  } catch {
    return new Response("No se pudo abrir el documento.", { status: 502 });
  }
}
