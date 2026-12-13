import "server-only";
import { isAlias } from "@/lib/identity/alias";
import { orgDisplayName } from "@/lib/identity/reset";
import { getMailer } from "@/lib/mail/mailer";
import { emailBrand } from "@/lib/mail/brand";
import { reprocannTermsEmail } from "@/lib/mail/templates";
import { sendTemplateForTenant, sendTextForTenant } from "@/lib/meta/send-for-tenant";
import type { TenantDb } from "@/lib/tenant/db";
import { TERMS_MARK, TERMS_STEPS, TERMS_TEMPLATE, termsIntro, termsWhatsAppText, type TermsNoticeKind } from "./messages";

const firstName = (n: string | null) => n?.trim().split(/\s+/)[0] || "hola";

export type TermsNoticeResult = { email: boolean; whatsapp: boolean };

/**
 * Avisa a la persona que su trámite está detenido hasta que acepte los términos en su cuenta de REPROCANN: por mail (Resend)
 * y por WhatsApp (Meta). Cada canal que sale queda registrado en el historial del trámite con la marca `aviso:<tipo>`, que
 * es también lo que evita repetir un recordatorio. Mejor esfuerzo: nunca lanza. Fuera de la ventana de 24 h de WhatsApp el
 * texto libre no se entrega: el mail y el recordatorio del equipo cubren ese caso.
 */
export async function sendTermsNotice(db: TenantDb, tenantId: string, caseId: string, kind: TermsNoticeKind): Promise<TermsNoticeResult> {
  const result: TermsNoticeResult = { email: false, whatsapp: false };
  try {
    const { data } = await db.from("reprocann_cases").select("contact:contacts(display_name,email,phone)").eq("id", caseId).eq("tenant_id", tenantId).maybeSingle();
    const raw = (data as { contact: unknown } | null)?.contact;
    const c = (Array.isArray(raw) ? raw[0] : raw) as { display_name: string | null; email: string | null; phone: string | null } | null;
    if (!c) return result;
    const orgName = await orgDisplayName(tenantId);
    const record = (channel: "email" | "whatsapp") =>
      db.from("case_events").insert({ tenant_id: tenantId, case_id: caseId, type: "cambio_estado", from_status: "consentimiento", to_status: "consentimiento", channel, status: "enviado", message: `${TERMS_MARK}${kind}` });

    if (c.email && !isAlias(c.email)) {
      const mail = reprocannTermsEmail({ orgName, intro: termsIntro(kind), steps: TERMS_STEPS, brand: await emailBrand(tenantId) });
      result.email = (await getMailer().send({ to: c.email, fromName: orgName, ...mail })).ok;
      if (result.email) await record("email");
    }
    if (c.phone) {
      const to = c.phone.replace(/\D/g, "");
      let r = await sendTextForTenant(tenantId, "whatsapp", to, termsWhatsAppText(c.display_name, kind, result.email));
      // Ventana de 24 h cerrada (131047): solo entra una plantilla aprobada.
      if (!r.ok && "graphCode" in r && r.graphCode === 131047) {
        r = await sendTemplateForTenant(tenantId, to, { ...TERMS_TEMPLATE, params: [firstName(c.display_name), orgName] });
        if (!r.ok) console.error("[terms-notice] la plantilla de WhatsApp no salió", "graphCode" in r ? r.graphCode : "sin-codigo");
      }
      result.whatsapp = r.ok;
      if (r.ok) await record("whatsapp");
    }
  } catch (e) {
    console.error("[terms-notice] falló el aviso", e instanceof Error ? e.message : "error");
  }
  return result;
}
