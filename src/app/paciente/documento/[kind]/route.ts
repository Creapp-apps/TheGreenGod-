import { getPatientSession } from "@/lib/paciente/session";
import { getTenantDb } from "@/lib/tenant/db";
import { getTenantStorage } from "@/lib/tenant/storage";
import { getBrandingForDocument } from "@/lib/brand/branding";
import { buildDeclaracionPdf } from "@/lib/asociacion/declaracion-pdf";
import { parseFiles } from "@/lib/socios/member-extras";
import { parseLegajo } from "@/lib/socios/legajo";
import { renderLegajoPdf } from "@/lib/socios/legajo-document";

// Documentos del propio paciente (con sesión): GET /paciente/documento/:tipo  (?descargar=1 para bajarlo)
// Tipos: credencial, credencial_dorso, dni_frente, dni_dorso, consent_reprocann, consent_ley25326, dj, legajo. Nunca se cachea.
export const dynamic = "force-dynamic";

const FILE_KINDS: Record<string, string> = {
  credencial: "credencial-reprocann-frente",
  credencial_dorso: "credencial-reprocann-dorso",
  dni_frente: "dni-frente",
  dni_dorso: "dni-dorso",
  consent_reprocann: "consentimiento-informado",
  consent_ley25326: "consentimiento-datos-personales",
};
const EXT: Record<string, string> = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

export async function GET(request: Request, { params }: { params: Promise<{ kind: string }> }) {
  const me = await getPatientSession();
  if (!me) return new Response("No autorizado", { status: 401 });
  const { kind } = await params;
  const download = new URL(request.url).searchParams.get("descargar") === "1";
  const send = (bytes: Uint8Array, mime: string, name: string) =>
    new Response(Buffer.from(bytes), { headers: { "Content-Type": mime, "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${name}"`, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });

  const db = getTenantDb(me.tenantId);
  const { data } = await db
    .from("members")
    .select("first_name,last_name,dni,birth_date,address,province,joined_at,legajo,files,source_lead_id,contact:contacts(phone,email)")
    .eq("id", me.memberId)
    .maybeSingle();
  const m = data as unknown as {
    first_name: string; last_name: string; dni: string; birth_date: string | null; address: string | null; province: string | null; joined_at: string | null;
    legajo: unknown; files: unknown; source_lead_id: string | null; contact: { phone: string | null; email: string | null } | null;
  } | null;
  if (!m) return new Response("Not found", { status: 404 });

  if (kind === "legajo") {
    const { bytes, base } = await renderLegajoPdf(me.tenantId, {
      id: me.memberId, first_name: m.first_name, last_name: m.last_name, dni: m.dni, birth_date: m.birth_date, joined_at: m.joined_at, address: m.address, province: m.province,
      phone: m.contact?.phone ?? null, email: m.contact?.email ?? null, legajo: parseLegajo(m.legajo), leadId: m.source_lead_id,
    });
    return send(bytes, "application/pdf", `${base}.pdf`);
  }

  if (kind === "dj") {
    if (!m.source_lead_id) return new Response("Not found", { status: 404 });
    const { data: lead } = await db.from("leads").select("dj_firma,dj_texto,dj_firmada_at,dj_version,dj_hash").eq("id", m.source_lead_id).maybeSingle();
    if (!lead?.dj_firma || !lead.dj_texto) return new Response("Not found", { status: 404 });
    const bytes = await buildDeclaracionPdf({ orgName: (await getBrandingForDocument(me.tenantId)).displayName, texto: lead.dj_texto, firma: lead.dj_firma, firmadaAt: lead.dj_firmada_at, version: lead.dj_version, hash: lead.dj_hash });
    return send(bytes, "application/pdf", "declaracion-jurada.pdf");
  }

  const name = Object.prototype.hasOwnProperty.call(FILE_KINDS, kind) ? FILE_KINDS[kind] : null;
  if (!name) return new Response("Not found", { status: 404 });
  const file = parseFiles(m.files).find((f) => f.kind === kind);
  const ext = file ? EXT[file.mime] : undefined;
  if (!file || !ext) return new Response("Not found", { status: 404 });
  const res = await fetch(await getTenantStorage(me.tenantId).signedUrl("org-documents", file.path, 60)).catch(() => null);
  if (!res || !res.ok) return new Response("Not found", { status: 404 });
  return send(new Uint8Array(await res.arrayBuffer()), file.mime, `${name}.${ext}`);
}
