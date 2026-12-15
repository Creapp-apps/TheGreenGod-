import "server-only";
import { getMailer } from "@/lib/mail/mailer";
import { sendTemplateForTenant } from "@/lib/meta/send-for-tenant";
import { getBrandingForDocument } from "@/lib/brand/branding";

export type CodeChannel = "whatsapp" | "email";

/** WhatsApp solo se usa con PATIENT_CODE_WA_ENABLED=1 y una plantilla aprobada (PATIENT_CODE_WA_TEMPLATE). Si no, el código sale por email. */
export function whatsappCodeEnabled(): boolean {
  return process.env.PATIENT_CODE_WA_ENABLED?.trim() === "1" && !!process.env.PATIENT_CODE_WA_TEMPLATE?.trim();
}

/** Canales por los que se manda el código (según la configuración, no según el socio: no revela quién existe). */
export function codeChannels(): CodeChannel[] {
  return whatsappCodeEnabled() ? ["whatsapp", "email"] : ["email"];
}

/**
 * Entrega el código de ingreso por todos los canales disponibles: WhatsApp (plantilla aprobada por Meta, idioma
 * PATIENT_CODE_WA_LANG, es_AR por defecto, código como único parámetro) y email. Devuelve por cuáles salió.
 */
export async function deliverPatientCode(tenantId: string, to: { phone: string | null; email: string | null }, code: string): Promise<CodeChannel[]> {
  const sent: CodeChannel[] = [];
  const template = process.env.PATIENT_CODE_WA_TEMPLATE?.trim();
  if (whatsappCodeEnabled() && template && to.phone) {
    const r = await sendTemplateForTenant(tenantId, to.phone, { name: template, language: process.env.PATIENT_CODE_WA_LANG?.trim() || "es_AR", params: [code], codeButton: true }).catch(() => null);
    if (r && r.ok) sent.push("whatsapp");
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
    if (r.ok) sent.push("email");
  }
  return sent;
}
