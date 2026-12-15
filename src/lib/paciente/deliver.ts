import "server-only";
import { getMailer } from "@/lib/mail/mailer";
import { sendTemplateForTenant } from "@/lib/meta/send-for-tenant";
import { getBrandingForDocument } from "@/lib/brand/branding";

/**
 * Entrega el código de ingreso. WhatsApp fuera de la ventana de 24 h exige una plantilla aprobada por Meta: su nombre sale de
 * PATIENT_CODE_WA_TEMPLATE (idioma PATIENT_CODE_WA_LANG, es_AR por defecto) y lleva el código como único parámetro.
 * Sin plantilla configurada (o si el envío falla) se usa el email del socio. Devuelve por qué canal salió, o null.
 */
export async function deliverPatientCode(tenantId: string, to: { phone: string | null; email: string | null }, code: string): Promise<"whatsapp" | "email" | null> {
  const template = process.env.PATIENT_CODE_WA_TEMPLATE?.trim();
  if (template && to.phone) {
    const r = await sendTemplateForTenant(tenantId, to.phone, { name: template, language: process.env.PATIENT_CODE_WA_LANG?.trim() || "es_AR", params: [code], codeButton: true }).catch(() => null);
    if (r && r.ok) return "whatsapp";
  }
  if (to.email) {
    const org = (await getBrandingForDocument(tenantId).catch(() => null))?.displayName ?? "tu asociación";
    const text = `Tu código para ingresar a ${org} es ${code}. Vence en 10 minutos. Si no lo pediste, ignorá este mensaje.`;
    const r = await getMailer().send({
      to: to.email,
      fromName: org,
      subject: `Tu código de ingreso: ${code}`,
      text,
      html: `<p>Tu código para ingresar a <b>${org.replace(/[<>&]/g, "")}</b> es:</p><p style="font-size:28px;font-weight:700;letter-spacing:4px">${code}</p><p>Vence en 10 minutos. Si no lo pediste, ignorá este mensaje.</p>`,
    }).catch(() => ({ ok: false }));
    if (r.ok) return "email";
  }
  return null;
}
