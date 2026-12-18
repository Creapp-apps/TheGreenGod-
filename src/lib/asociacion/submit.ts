// Creación del lead de asociación con la declaración jurada firmada.
// Módulo plano (sin "use server"): lo comparten la web y la firma por link.
import { documentosForLead, type DocKind, type DocRef } from "./documentos";
import { createHash } from "node:crypto";
import { ORG_SETTINGS_KEY, parseOrg } from "@/lib/org/settings";
import { buildDeclaracionJurada, djPlainText, type DjPatient } from "@/lib/asociacion/declaracion-jurada";
import { buildSolicitudAlta, saPlainText } from "@/lib/asociacion/solicitud-alta";
import { insertSolicitudFirma } from "@/lib/asociacion/solicitud-firma";
import { resolveContactId } from "@/lib/socios/contacts";
import { refreshContactFromForm } from "@/lib/asociacion/contact-refresh";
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
  provincia: string; medico_tratante: string; medico_matricula: string; diagnostico: string; codigo_vinculacion?: string;
}): DjPatient => ({
  nombre: v.nombre, apellido: v.apellido, dni: v.dni, domicilio: v.domicilio, localidad: v.localidad,
  provincia: v.provincia, medico_tratante: v.medico_tratante, medico_matricula: v.medico_matricula,
  // Con el consentimiento adjunto puede venir vacío: la declaración remite al documento firmado por el profesional.
  diagnostico: v.diagnostico.trim() || "las patologías consignadas en el consentimiento informado adjunto",
  ...(v.codigo_vinculacion ? { codigo_vinculacion: v.codigo_vinculacion } : {}),
});

/**
 * La firma por enlace crea una solicitud NUEVA (con la declaración y los datos). La persona ya estaba en Incorporación con otra
 * solicitud (la de su chat): se pasa el chat y la tarjeta a la solicitud firmada, para que la tarjeta muestre «DJ firmada» y sus datos.
 * Mejor esfuerzo: nunca cambia el resultado de la firma.
 */
export async function linkSignedLead(db: Db, conversationId: string, leadId: string, contactId: string): Promise<void> {
  try {
    const { data: conv } = await db.from("conversations").select("lead_id").eq("id", conversationId).maybeSingle();
    const oldLead = (conv as { lead_id: string | null } | null)?.lead_id ?? null;
    await db.from("conversations").update({ lead_id: leadId, contact_id: contactId }).eq("id", conversationId);
    if (!oldLead || oldLead === leadId) return;
    const { data: has } = await db.from("member_onboarding").select("id").eq("lead_id", leadId).maybeSingle();
    if (!has) await db.from("member_onboarding").update({ lead_id: leadId } as never).eq("lead_id", oldLead);
    // La solicitud firmada ya entró sola a «En proceso»: la tarjeta vieja del chat se unifica con ella (queda descartada, no duplicada).
    else await db.from("member_onboarding").update({ step: "descartada", step_changed_at: new Date().toISOString(), notes: "Unificada con su solicitud completa" } as never).eq("lead_id", oldLead).in("step", ["en_proceso", "en_revision_medica", "reprocann_tramite"]);
  } catch {
    console.error("[asociacion] no se pudo enlazar la firma con la tarjeta de incorporación");
  }
}

/**
 * Una solicitud firmada entra sola al tablero de Incorporación en «En proceso»: el equipo no tiene que enviarla a mano.
 * No lo hace si la persona ya es socia. Mejor esfuerzo: nunca cambia el resultado de la firma.
 */
async function startOnboarding(db: Db, leadId: string, contactId: string): Promise<void> {
  try {
    const { data: member } = await db.from("members").select("id").eq("contact_id", contactId).maybeSingle();
    if (member) return;
    const { data: has } = await db.from("member_onboarding").select("id").eq("lead_id", leadId).maybeSingle();
    if (has) return;
    await db.from("member_onboarding").insert({ lead_id: leadId, step: "en_proceso", step_changed_at: new Date().toISOString() } as never);
  } catch {
    console.error("[asociacion] no se pudo iniciar la incorporación");
  }
}

export async function createAsociacionLead(
  db: Db,
  v: AsociacionDatosInput,
  firma: string,
  signedAt: Date,
  /** Documentos subidos en el enlace de firma (referencias ya validadas por `docsFromDraft`). */
  docs: Partial<Record<DocKind, DocRef>> = {},
  /** Cruce del consentimiento con nombre y DNI (lo calcula el servidor; nunca viene del navegador). */
  consentCheck?: { status: string; motivo?: string; via?: string },
  /** Cuándo declaró la persona que actualizó el lugar de cultivo en su REPROCANN (del borrador). */
  cultivoAt?: string | null,
  /** Solicitud de membresía firmada en el paso Documentos (firma y momento de la firma). Sin ella no se crea nada. */
  solicitud: { firma: string; firmadaAt: Date } | null = null,
): Promise<{ ok: boolean; error?: string; copia?: CopiaFirmada; leadId?: string; contactId?: string }> {
  if (!solicitud) return { ok: false, error: "solicitud_pendiente" };
  // Los textos firmados se vuelven a armar en el servidor: es lo que queda como evidencia.
  const org = await loadOrg(db);
  const built = buildDeclaracionJurada(toPatient(v), org, signedAt);
  // El texto de la solicitud lleva el día en que la persona la firmó (en Documentos), no el del envío final.
  const builtSa = buildSolicitudAlta(toPatient(v), org, solicitud.firmadaAt);
  if (!built.ok || !builtSa.ok) {
    console.error("[asociacion] documento no disponible: completar razón social y CUIT en /admin/ajustes");
    return { ok: false, error: "documento_no_disponible" };
  }
  const texto = djPlainText(built.doc);

  const c = await resolveContactId(db, {
    email: v.email ?? null,
    phone: v.telefono ?? null,
    display: `${v.nombre} ${v.apellido}`,
  });
  if (c.error || !c.contactId) return { ok: false, error: "error" };
  // Contacto que ya existía (el del chat): se completan su email y su nombre con lo firmado. Mejor esfuerzo.
  const signed = { display: `${v.nombre} ${v.apellido}`.trim(), email: v.email ?? null, phone: v.telefono ?? null };
  const { nombreAnterior, emailAnterior } = c.found ? await refreshContactFromForm(db, c.contactId, signed) : { nombreAnterior: null, emailAnterior: null };
  const { error: ce } = await db.from("consents").insert({
    contact_id: c.contactId,
    kind: "asociacion_web",
    accepted_at: signedAt.toISOString(),
  });
  if (ce) return { ok: false, error: "error" };
  const subidos = documentosForLead(docs, cultivoAt);
  const dj_hash = createHash("sha256").update(texto).update(firma).digest("hex");
  const { data: created, error: le } = await db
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
      ...(nombreAnterior || emailAnterior
        ? {
            notes: [
              nombreAnterior ? `El contacto ya existía con el nombre «${nombreAnterior}» (mismo email o teléfono). Se actualizó al nombre firmado.` : null,
              emailAnterior ? `Tenía otro email cargado («${emailAnterior}»). Se actualizó al email firmado.` : null,
            ]
              .filter(Boolean)
              .join(" "),
          }
        : {}),
      dj_firma: firma,
      dj_firmada_at: signedAt.toISOString(),
      dj_version: built.doc.version,
      dj_texto: texto,
      dj_hash,
      ...(v.consentimiento_doc ?? subidos.consentimiento_doc
        ? { consentimiento_doc: { ...(v.consentimiento_doc ?? subidos.consentimiento_doc), ...(consentCheck ? { check: consentCheck } : {}) } }
        : {}),
      ...(subidos.documentos ? { documentos: subidos.documentos } : {}),
      ...(v.fecha_nacimiento ? { fecha_nacimiento: v.fecha_nacimiento } : {}),
    } as never)
    .select("id")
    .single();
  if (le) return { ok: false, error: "error" };
  const newLeadId = (created as { id: string } | null)?.id;
  if (!newLeadId) return { ok: false, error: "error" };
  // La solicitud firmada se guarda junto al lead; si no se puede, el lead no queda (nunca un trámite sin su solicitud).
  const guardada = await insertSolicitudFirma(db, { leadId: newLeadId, texto: saPlainText(builtSa.doc), firma: solicitud.firma, version: builtSa.doc.version, firmadaAt: solicitud.firmadaAt });
  if (!guardada.ok) {
    const { error: de } = await db.from("leads").delete().eq("id", newLeadId);
    if (de) console.error("[asociacion] no se pudo deshacer el lead sin solicitud", { leadId: newLeadId });
    return { ok: false, error: "error" };
  }
  await startOnboarding(db, newLeadId, c.contactId);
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
    leadId: (created as { id: string } | null)?.id,
    contactId: c.contactId,
    copia: { email: v.email, nombre: v.nombre, texto, firma, firmadaAt: signedAt.toISOString(), version: built.doc.version, hash: dj_hash },
  };
}
