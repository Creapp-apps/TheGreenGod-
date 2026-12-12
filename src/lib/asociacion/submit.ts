// Creación del lead de asociación con la declaración jurada firmada.
// Módulo plano (sin "use server"): lo comparten la web y la firma por link.
import { createHash } from "node:crypto";
import { ORG_SETTINGS_KEY, parseOrg } from "@/lib/org/settings";
import { buildDeclaracionJurada, djPlainText, type DjPatient } from "@/lib/asociacion/declaracion-jurada";
import { resolveContactId } from "@/lib/socios/contacts";
import type { AsociacionDatosInput } from "@/lib/publico/schemas";
import type { CopiaFirmada } from "@/lib/asociacion/copia-email";
import type { TenantDb } from "@/lib/tenant/db";
import { notifyPush } from "@/lib/push/send";

/** Cliente de datos de UNA ONG (getTenantDb): solo `from`. */
type Db = Pick<TenantDb, "from"> & { tenantId?: string };

export async function loadOrg(db: Db) {
  const { data } = await db.from("business_settings").select("value").eq("key", ORG_SETTINGS_KEY).maybeSingle();
  return parseOrg((data as { value?: unknown } | null)?.value);
}

export const toPatient = (v: {
  nombre: string; apellido: string; dni: string; domicilio: string; localidad: string;
  provincia: string; medico_tratante: string; medico_matricula: string; diagnostico: string;
}): DjPatient => ({
  nombre: v.nombre, apellido: v.apellido, dni: v.dni, domicilio: v.domicilio, localidad: v.localidad,
  provincia: v.provincia, medico_tratante: v.medico_tratante, medico_matricula: v.medico_matricula,
  diagnostico: v.diagnostico,
});

export async function createAsociacionLead(
  db: Db,
  v: AsociacionDatosInput,
  firma: string,
  signedAt: Date,
): Promise<{ ok: boolean; error?: string; copia?: CopiaFirmada }> {
  // El texto firmado se vuelve a armar en el servidor: es lo que queda como evidencia.
  const built = buildDeclaracionJurada(toPatient(v), await loadOrg(db), signedAt);
  if (!built.ok) {
    console.error("[asociacion] DJ no disponible: completar razón social y CUIT en /admin/ajustes");
    return { ok: false, error: "documento_no_disponible" };
  }
  const texto = djPlainText(built.doc);

  const c = await resolveContactId(db, {
    email: v.email ?? null,
    phone: v.telefono ?? null,
    display: `${v.nombre} ${v.apellido}`,
  });
  if (c.error || !c.contactId) return { ok: false, error: "error" };
  const { error: ce } = await db.from("consents").insert({
    contact_id: c.contactId,
    kind: "asociacion_web",
    accepted_at: signedAt.toISOString(),
  });
  if (ce) return { ok: false, error: "error" };
  const dj_hash = createHash("sha256").update(texto).update(firma).digest("hex");
  const { error: le } = await db
    .from("leads")
    .insert({
      contact_id: c.contactId,
      channel_source: "asociacion",
      codigo_vinculacion: v.codigo_vinculacion,
      dni: v.dni,
      edad: v.edad,
      domicilio: v.domicilio,
      localidad: v.localidad,
      provincia: v.provincia,
      medico_tratante: v.medico_tratante,
      medico_matricula: v.medico_matricula,
      diagnostico: v.diagnostico,
      dj_firma: firma,
      dj_firmada_at: signedAt.toISOString(),
      dj_version: built.doc.version,
      dj_texto: texto,
      dj_hash,
    })
    .select("id")
    .single();
  if (le) return { ok: false, error: "error" };
  // Aviso al equipo: la persona firmó online, su trámite queda listo para finalizar. Mejor esfuerzo (nunca rompe la firma).
  // El texto lleva solo el nombre: la pantalla bloqueada no debe mostrar más datos.
  if (db.tenantId) {
    await notifyPush(db.tenantId, "firma", {
      title: "Declaración jurada firmada",
      body: `${v.nombre} ${v.apellido} ha firmado la declaración jurada. Tocá acá para finalizar su gestión.`,
      url: "/admin/incorporacion",
      tag: `dj-${dj_hash.slice(0, 12)}`,
    });
  }
  return {
    ok: true,
    copia: { email: v.email, nombre: v.nombre, texto, firma, firmadaAt: signedAt.toISOString(), version: built.doc.version, hash: dj_hash },
  };
}
