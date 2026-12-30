import "server-only";
import { getTenantDb } from "@/lib/tenant/db";
import { getBrandingForDocument } from "@/lib/brand/branding";
import { fetchLogoBytes } from "@/lib/brand/logo-bytes";
import { LEGAJO_DOCS, cultivoActualizado, legajoChecklist, parseLegajo, type Legajo } from "@/lib/socios/legajo";
import { parseFiles } from "@/lib/socios/member-extras";
import { buildLegajoPdf, legajoFileBase, type LegajoPdfDoc } from "@/lib/socios/legajo-pdf";
import { loadOrg } from "@/lib/asociacion/submit";
import { getTenantStorage } from "@/lib/tenant/storage";
import { buildDeclaracionPdf } from "@/lib/asociacion/declaracion-pdf";
import { solicitudPapelRef } from "@/lib/asociacion/documentos";

export type LegajoMember = {
  id: string;
  first_name: string;
  last_name: string;
  dni: string;
  birth_date: string | null;
  joined_at: string | null;
  address: string | null;
  province: string | null;
  phone: string | null;
  email: string | null;
  legajo: Legajo;
  leadId: string | null;
};

/** «Legajo de paciente» en PDF. Quién puede pedirlo lo decide quien llama (panel con permiso, o el propio paciente con sesión). */
export async function renderLegajoPdf(tenantId: string, m: LegajoMember): Promise<{ bytes: Uint8Array; base: string }> {
  const id = m.id;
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
  // Un mismo archivo puede estar cargado como frente y dorso (credencial o DNI con las dos caras en un solo PDF): se incluye una sola vez.
  const paths = new Set<string>();
  const all = loaded.filter((d): d is LegajoPdfDoc => {
    if (!d) return false;
    const path = files.find((x) => x.kind === d.kind)?.path;
    if (path && paths.has(path)) return false;
    if (path) paths.add(path);
    return true;
  });
  // Declaración jurada firmada (obligatoria): se arma con la evidencia guardada en la solicitud de origen.
  let djPdf: Uint8Array | null = null;
  if (m.leadId) {
    const { data: lead } = await getTenantDb(tenantId).from("leads").select("dj_firma,dj_texto,dj_firmada_at,dj_version,dj_hash").eq("id", m.leadId).maybeSingle();
    if (lead?.dj_firma && lead.dj_texto) {
      try {
        djPdf = await buildDeclaracionPdf({ orgName: (await getBrandingForDocument(tenantId)).displayName, texto: lead.dj_texto, firma: lead.dj_firma, firmadaAt: lead.dj_firmada_at, version: lead.dj_version, hash: lead.dj_hash });
      } catch (e) {
        console.error("[legajo] declaración jurada no se pudo armar", { id, e: e instanceof Error ? e.message : "error" });
      }
    }
  }
  // Nota de solicitud de membresía firmada (lead_firmas): se anexa a continuación de la DJ. Sin la tabla (0099 sin aplicar) o sin firma, el legajo sale igual.
  let solicitudPdf: Uint8Array | null = null;
  if (m.leadId) {
    const { data: sf } = await getTenantDb(tenantId).from("lead_firmas").select("texto,firma,firmada_at,version,hash").eq("lead_id", m.leadId).eq("kind", "solicitud_alta").maybeSingle();
    if (sf?.firma && sf.texto) {
      try {
        solicitudPdf = await buildDeclaracionPdf({ orgName: (await getBrandingForDocument(tenantId)).displayName, texto: sf.texto, firma: sf.firma, firmadaAt: sf.firmada_at, version: sf.version, hash: sf.hash, pdfTitle: "Nota de solicitud de membresía" });
      } catch (e) {
        console.error("[legajo] solicitud de membresía no se pudo armar", { id, e: e instanceof Error ? e.message : "error" });
      }
    }
  }
  // Hoja «Solicitud / Declaración jurada» firmada en papel (foto o PDF que subió el equipo): cubre las dos si no hay firma online.
  let papel: { bytes: Uint8Array; mime: string } | null = null;
  if (m.leadId && !(djPdf && solicitudPdf)) {
    const { data: l } = await getTenantDb(tenantId).from("leads").select("documentos").eq("id", m.leadId).maybeSingle();
    const ref = solicitudPapelRef((l as { documentos?: unknown } | null)?.documentos);
    const bytes = ref ? await fetchFile(`${tenantId}/documentos/${ref.file}`) : null;
    if (bytes) papel = { bytes, mime: { pdf: "application/pdf", png: "image/png", webp: "image/webp" }[ref!.file.split(".").pop()!.toLowerCase()] ?? "image/jpeg" };
  }
  if (papel && !djPdf && !solicitudPdf) all.push({ kind: "solicitud", label: "Nota de solicitud de membresía / Declaración jurada firmada", mime: papel.mime, bytes: papel.bytes });
  if (djPdf) all.push({ kind: "dj", label: "Declaración jurada firmada", mime: "application/pdf", bytes: djPdf });
  if (solicitudPdf) all.push({ kind: "solicitud", label: "Nota de solicitud de membresía firmada", mime: "application/pdf", bytes: solicitudPdf });
  const cultivoOng = (await loadOrg(getTenantDb(tenantId))).cultivo_address;
  const brand = await getBrandingForDocument(tenantId);
  const logo = await fetchLogoBytes(brand.logoMarkUrl, tenantId);
  const bytes = await buildLegajoPdf({
    brandName: brand.displayName,
    primary: brand.palette.primary,
    logo,
    issuedOn: new Intl.DateTimeFormat("es-AR", { dateStyle: "short", timeZone: "America/Argentina/Buenos_Aires" }).format(new Date()),
    member: { first_name: m.first_name, last_name: m.last_name, dni: m.dni, birth_date: m.birth_date, joined_at: m.joined_at, address: m.address, province: m.province, phone: m.phone, email: m.email },
    legajo: m.legajo,
    cultivoOng,
    checklist: [{ label: "Declaración jurada firmada", done: Boolean(djPdf) || Boolean(papel) }, { label: "Cultivo actualizado a la ONG en REPROCANN", done: cultivoActualizado(parseLegajo(m.legajo), cultivoOng) !== null }, ...legajoChecklist(files, { djFirmada: Boolean(djPdf) || Boolean(papel), solicitudFirmada: Boolean(solicitudPdf) || Boolean(papel) })],
    djPendiente: !djPdf && !papel,
    photo: all.find((d) => d.kind === "foto_legajo") ?? null,
    docs: all.filter((d) => d.kind !== "foto_legajo"),
  });

  return { bytes, base: legajoFileBase(m.first_name, m.last_name) };
}
