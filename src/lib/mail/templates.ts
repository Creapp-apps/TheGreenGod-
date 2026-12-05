// Plantillas de mail en es-AR (voseo). Solo llevan el nombre de la ONG y un enlace de un solo uso.
import { sanitizeMetaText } from "@/lib/brand/sanitize";

export type EmailInput = {
  orgName: string;
  link: string;
  expiresHours: number;
  /** Pie "Gestionado con MiONG". Por defecto true. */
  platformFooter?: boolean;
};
const ORG_NAME_MAX = 80;
/** Nombre de la ONG apto para asunto y cuerpo: sin saltos de línea ni caracteres bidi/de control (header injection). */
export const safeOrgName = (name: string): string => sanitizeMetaText(name, ORG_NAME_MAX) || "MiONG";
export const PLATFORM_FOOTER = "Gestionado con MiONG";
export type EmailContent = { subject: string; html: string; text: string };

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

function build(subject: string, intro: string, cta: string, { orgName: rawOrgName, link, expiresHours, platformFooter = true }: EmailInput): EmailContent {
  const orgName = safeOrgName(rawOrgName);
  // El href solo admite http(s): evita esquemas como javascript: o data:.
  if (!/^https?:\/\//i.test(link)) throw new Error("template: link inválido (solo http/https)");
  const vence = `El enlace es de un solo uso y vence en ${expiresHours} ${expiresHours === 1 ? "hora" : "horas"}.`;
  const ignorar = "Si no lo esperabas, ignorá este mensaje.";
  return {
    subject,
    text: `${intro}\n\n${cta}: ${link}\n\n${vence}\n${ignorar}\n\n— ${orgName}${platformFooter ? `\n${PLATFORM_FOOTER}` : ""}`,
    html: `<p>${esc(intro)}</p><p><a href="${esc(link)}">${esc(cta)}</a></p><p>${esc(vence)}<br>${esc(ignorar)}</p><p>— ${esc(orgName)}</p>${platformFooter ? `<p style="color:#666;font-size:12px">${PLATFORM_FOOTER}</p>` : ""}`,
  };
}

export function inviteEmail(i: EmailInput): EmailContent {
  return build(
    `Te invitaron a ${safeOrgName(i.orgName)}`,
    `Te invitaron a sumarte al equipo de ${safeOrgName(i.orgName)}. Creá tu contraseña para empezar.`,
    "Aceptar la invitación",
    i,
  );
}

export function resetEmail(i: EmailInput): EmailContent {
  return build(
    `Restablecé tu contraseña de ${safeOrgName(i.orgName)}`,
    `Pediste restablecer tu contraseña en ${safeOrgName(i.orgName)}. Elegí una nueva desde este enlace.`,
    "Restablecer la contraseña",
    i,
  );
}
