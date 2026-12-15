import { requireAnyPermission } from "@/lib/auth/roles";
import { getTenantDb } from "@/lib/tenant/db";
import { getBrandingForDocument } from "@/lib/brand/branding";
import { fetchLogoBytes } from "@/lib/brand/logo-bytes";
import { fichaDisposition } from "@/lib/asociacion/ficha-nombre";
import { getMember } from "@/app/admin/socios/actions";
import { LEGAJO_DOCS, legajoChecklist, parseLegajo } from "@/lib/socios/legajo";
import { parseFiles } from "@/lib/socios/member-extras";
import { buildLegajoPdf, legajoFileBase, type LegajoPdfDoc } from "@/lib/socios/legajo-pdf";
import { getTenantStorage } from "@/lib/tenant/storage";
import { buildDeclaracionPdf } from "@/lib/asociacion/declaracion-pdf";

// «Legajo de paciente» en PDF (carátula, ficha, control de documentos y firmas).
//   GET /admin/legajo-socio/:memberId               -> se abre en el navegador
//   GET /admin/legajo-socio/:memberId?descargar=1   -> se descarga
// getMember aplica el alcance de la sesión (el médico, solo sus pacientes). Incluye datos de salud: no se cachea.
export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { tenantId } = await requireAnyPermission("socios.todos", "socios.propios");
  const { id } = await params;
  const m = await getMember(id);
  if (!m) return new Response("Not found", { status: 404 });

  const { data } = await getTenantDb(tenantId).from("members").select("files").eq("id", id).maybeSingle();
  const files = parseFiles((data as { files?: unknown } | null)?.files);
  // Foto del legajo, DNI, credencial y consentimiento firmado: se anexan al PDF. Lo que no se pueda leer, se omite.
  const storage = getTenantStorage(tenantId);
  const fetchFile = async (path: string): Promise<Uint8Array | null> => {
    try {
      const res = await fetch(await storage.signedUrl("org-documents", path, 60));
      if (!res.ok) return null;
      const buf = new Uint8Array(await res.arrayBuffer());
      return buf.length <= 12 * 1024 * 1024 ? buf : null;
    } catch {
      return null;
    }
  };
  const kinds = ["foto_legajo", "dni_frente", "dni_dorso", "credencial", "credencial_dorso", "consent_reprocann"];
  const loaded = await Promise.all(
    kinds.map(async (k) => {
      const f = files.find((x) => x.kind === k);
      const bytes = f ? await fetchFile(f.path) : null;
      return f && bytes ? { kind: k, label: LEGAJO_DOCS.find((d) => d.kind === k)?.label ?? k, mime: f.mime, bytes } : null;
    }),
  );
  const all = loaded.filter((d): d is LegajoPdfDoc => Boolean(d));
  // Declaración jurada firmada (obligatoria): se arma con la evidencia guardada en la solicitud de origen.
  let djPdf: Uint8Array | null = null;
  if (m.lead?.id) {
    const { data: lead } = await getTenantDb(tenantId).from("leads").select("dj_firma,dj_texto,dj_firmada_at,dj_version,dj_hash").eq("id", m.lead.id).maybeSingle();
    if (lead?.dj_firma && lead.dj_texto) {
      try {
        djPdf = await buildDeclaracionPdf({ orgName: (await getBrandingForDocument(tenantId)).displayName, texto: lead.dj_texto, firma: lead.dj_firma, firmadaAt: lead.dj_firmada_at, version: lead.dj_version, hash: lead.dj_hash });
      } catch (e) {
        console.error("[legajo-socio] declaración jurada no se pudo armar", { id, e: e instanceof Error ? e.message : "error" });
      }
    }
  }
  if (djPdf) all.push({ kind: "dj", label: "Declaración jurada firmada", mime: "application/pdf", bytes: djPdf });
  const brand = await getBrandingForDocument(tenantId);
  const logo = await fetchLogoBytes(brand.logoMarkUrl, tenantId);
  const bytes = await buildLegajoPdf({
    brandName: brand.displayName,
    primary: brand.palette.primary,
    logo,
    issuedOn: new Intl.DateTimeFormat("es-AR", { dateStyle: "short", timeZone: "America/Argentina/Buenos_Aires" }).format(new Date()),
    member: { first_name: m.first_name, last_name: m.last_name, dni: m.dni, birth_date: m.birth_date, joined_at: m.joined_at, address: m.address, province: m.province, phone: m.contact?.phone ?? null, email: m.contact?.email ?? null },
    legajo: m.legajo,
    checklist: [{ label: "Declaración jurada firmada", done: Boolean(djPdf) }, { label: "Cultivo actualizado a la ONG en REPROCANN", done: Boolean(parseLegajo(m.legajo).cultivo_confirmado) }, ...legajoChecklist(files)],
    djPendiente: !djPdf,
    photo: all.find((d) => d.kind === "foto_legajo") ?? null,
    docs: all.filter((d) => d.kind !== "foto_legajo"),
  });

  const download = new URL(request.url).searchParams.get("descargar") === "1";
  return new Response(Buffer.from(bytes), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": fichaDisposition(download ? "attachment" : "inline", legajoFileBase(m.first_name, m.last_name)),
      "Cache-Control": "private, no-store",
    },
  });
}
