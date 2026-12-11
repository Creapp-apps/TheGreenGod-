import { requirePermission } from "@/lib/auth/roles";
import { getTenantDb } from "@/lib/tenant/db";
import { getBrandingForDocument } from "@/lib/brand/branding";
import { fetchLogoBytes } from "@/lib/brand/logo-bytes";
import { describeDraft } from "@/lib/asociacion/datos-tramite";
import { buildFichaSocioPdf } from "@/lib/asociacion/ficha-pdf";
import { hasDraftData } from "@/lib/asociacion/retomar";
import { fichaDisposition, fichaFileBase } from "@/lib/asociacion/ficha-nombre";

// «Ficha de socio» en PDF con lo cargado hasta ahora en el trámite de asociación (borrador sin firmar).
//   GET /admin/ficha-socio/:conversationId               -> se abre en el navegador
//   GET /admin/ficha-socio/:conversationId?descargar=1   -> se descarga
// Solo staff con acceso a la bandeja; la ONG sale de la sesión verificada. Incluye datos de salud: no se cachea ni se loguea.
export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { tenantId } = await requirePermission("bandeja");
  const { id } = await params;
  if (!UUID.test(id)) return new Response("Not found", { status: 404 });

  const db = getTenantDb(tenantId);
  const { data: conv } = await db.from("conversations").select("id,channel,contact_name").eq("id", id).maybeSingle();
  const c = conv as { id: string; channel: string; contact_name: string | null } | null;
  if (!c) return new Response("Not found", { status: 404 });
  const { data: row } = await db.from("asociacion_borradores").select("data,used_at").eq("conversation_id", id).maybeSingle();
  const r = row as { data: Record<string, string> | null; used_at: string | null } | null;
  if (!r || r.used_at || !hasDraftData(r.data)) return new Response("Este chat no tiene datos de un trámite para exportar.", { status: 404 });

  const datos = describeDraft(r.data ?? {}, c.channel);
  const brand = await getBrandingForDocument(tenantId);
  const logo = await fetchLogoBytes(brand.logoMarkUrl, tenantId);
  const bytes = await buildFichaSocioPdf({
    brandName: brand.displayName,
    primary: brand.palette.primary,
    logo,
    issuedOn: new Intl.DateTimeFormat("es-AR", { dateStyle: "short", timeZone: "America/Argentina/Buenos_Aires" }).format(new Date()),
    filas: datos.filas,
  });

  const download = new URL(request.url).searchParams.get("descargar") === "1";
  const base = fichaFileBase(r.data?.nombre, r.data?.apellido, c.contact_name);
  return new Response(Buffer.from(bytes), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": fichaDisposition(download ? "attachment" : "inline", base),
      "Cache-Control": "private, no-store",
    },
  });
}
