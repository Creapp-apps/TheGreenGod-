// Plantillas de mail en es-AR (voseo). Solo llevan el nombre de la ONG y un enlace de un solo uso.
import { sanitizeMetaText } from "@/lib/brand/sanitize";

export type EmailInput = {
  orgName: string;
  link: string;
  expiresHours: number;
  /** Pie "Gestionado con MiONG". Por defecto true. */
  platformFooter?: boolean;
  /** Marca de la ONG: con ella el mail lleva encabezado de color, logo y botón. Sin ella, versión simple. */
  brand?: EmailBrand;
};
export type EmailBrand = { logoUrl?: string | null; tagline?: string | null; primary: string; tint: string; ink: string };
const ORG_NAME_MAX = 80;
/** Nombre de la ONG apto para asunto y cuerpo: sin saltos de línea ni caracteres bidi/de control (header injection). */
export const safeOrgName = (name: string): string => sanitizeMetaText(name, ORG_NAME_MAX) || "MiONG";
export const PLATFORM_FOOTER = "Gestionado con MiONG";
const HEX = /^#[0-9a-f]{6}$/i;
export type EmailContent = { subject: string; html: string; text: string };

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

function build(subject: string, intro: string, cta: string, { orgName: rawOrgName, link, expiresHours, platformFooter = true, brand }: EmailInput): EmailContent {
  const orgName = safeOrgName(rawOrgName);
  // El href solo admite http(s): evita esquemas como javascript: o data:.
  if (!/^https?:\/\//i.test(link)) throw new Error("template: link inválido (solo http/https)");
  const vence = `El enlace es de un solo uso y vence en ${expiresHours} ${expiresHours === 1 ? "hora" : "horas"}.`;
  const ignorar = "Si no lo esperabas, ignorá este mensaje.";
  if (brand) {
    const c = (v: string, d: string) => (HEX.test(v) ? v : d);
    const primary = c(brand.primary, "#2f5d46");
    const tint = c(brand.tint, "#f3f7f4");
    const ink = c(brand.ink, "#1f2a24");
    const logo = brand.logoUrl && /^https?:\/\//i.test(brand.logoUrl) ? brand.logoUrl : null;
    const header = logo
      ? `<img src="${esc(logo)}" alt="${esc(orgName)}" height="64" style="display:block;margin:0 auto;max-height:64px;width:auto;border:0">`
      : `<span style="font-size:22px;font-weight:700;color:${primary}">${esc(orgName)}</span>`;
    const html =
      `<!doctype html><html lang="es"><body style="margin:0;padding:24px 12px;background:${tint};font-family:Arial,Helvetica,sans-serif;color:${ink}">` +
      `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:12px;overflow:hidden">` +
      `<tr><td align="center" style="background:#ffffff;border-bottom:4px solid ${primary};padding:24px 20px">${header}</td></tr>` +
      `<tr><td style="padding:28px 28px 8px">` +
      `<h1 style="margin:0 0 16px;font-size:22px;line-height:1.3;color:${primary}">${esc(subject)}</h1>` +
      `<p style="margin:0 0 20px;font-size:15px;line-height:1.6">${esc(intro)}</p>` +
      `<p style="margin:0 0 20px"><a href="${esc(link)}" style="display:inline-block;background:${primary};color:#ffffff;text-decoration:none;font-weight:700;font-size:15px;padding:12px 24px;border-radius:8px">${esc(cta)}</a></p>` +
      `<p style="margin:0 0 14px;font-size:13px;line-height:1.5;color:#666">${esc(vence)}<br>${esc(ignorar)}</p>` +
      `<p style="margin:0 0 4px;font-size:15px">— Equipo de ${esc(orgName)}</p>` +
      `</td></tr>` +
      `<tr><td style="padding:16px 28px 24px;font-size:12px;color:#888">${platformFooter ? PLATFORM_FOOTER : "&nbsp;"}</td></tr>` +
      `</table></body></html>`;
    return {
      subject,
      html,
      text: `${intro}\n\n${cta}: ${link}\n\n${vence}\n${ignorar}\n\n— Equipo de ${orgName}${platformFooter ? `\n${PLATFORM_FOOTER}` : ""}`,
    };
  }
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

/**
 * Aviso al Presidente cuando la plataforma suspende o cancela la ONG. Genérico a propósito: no lleva el motivo interno,
 * ni fechas, ni enlaces, ni datos de la ONG; solo su nombre y cómo seguir.
 */
export function tenantStatusEmail(i: { orgName: string; status: "suspended" | "cancelled"; platformFooter?: boolean }): EmailContent {
  const orgName = safeOrgName(i.orgName);
  const footer = i.platformFooter ?? true;
  const subject = i.status === "suspended" ? `Se suspendió el servicio de ${orgName}` : `Se canceló el servicio de ${orgName}`;
  const intro =
    i.status === "suspended"
      ? `El servicio de ${orgName} en MiONG fue suspendido. Mientras dure la suspensión, el sitio y el panel no están disponibles.`
      : `El servicio de ${orgName} en MiONG fue cancelado. El sitio y el panel ya no están disponibles.`;
  const next = "Si tenés dudas o querés regularizar la situación, respondé a este correo o escribinos.";
  return {
    subject,
    text: `${intro}\n\n${next}\n\n— ${orgName}${footer ? `\n${PLATFORM_FOOTER}` : ""}`,
    html: `<p>${esc(intro)}</p><p>${esc(next)}</p><p>— ${esc(orgName)}</p>${footer ? `<p style="color:#666;font-size:12px">${PLATFORM_FOOTER}</p>` : ""}`,
  };
}

export type WelcomeSignedInput = {
  nombre: string;
  orgName: string;
  tagline?: string | null;
  /** URL pública del logo de la ONG (http/https); sin ella el encabezado lleva el nombre. */
  logoUrl?: string | null;
  primary: string;
  tint: string;
  ink: string;
  platformFooter?: boolean;
};

/** Bienvenida al socio al firmar la declaración jurada. La copia firmada va como PDF adjunto (la arma quien envía). */
export function welcomeSignedEmail(i: WelcomeSignedInput): EmailContent {
  const orgName = safeOrgName(i.orgName);
  const nombre = sanitizeMetaText(i.nombre, 60) || "";
  const footer = i.platformFooter ?? true;
  const color = (c: string, d: string) => (HEX.test(c) ? c : d);
  const primary = color(i.primary, "#2f5d46");
  const tint = color(i.tint, "#f3f7f4");
  const ink = color(i.ink, "#1f2a24");
  const logo = i.logoUrl && /^https?:\/\//i.test(i.logoUrl) ? i.logoUrl : null;
  const tagline = i.tagline ? sanitizeMetaText(i.tagline, 120) : "";

  const subject = `¡Bienvenido/a a ${orgName}! Ya sos parte de la asociación`;
  const saludo = nombre ? `¡Hola, ${nombre}!` : "¡Hola!";
  const titulo = `¡Bienvenido/a a ${orgName}!`;
  const parrafos = [
    "Ya sos parte de la asociación. Recibimos tu solicitud y tu declaración jurada firmada.",
    "Te adjuntamos una copia en PDF: podés abrirla desde acá mismo, descargarla y guardarla. Es tu comprobante.",
    "Nuestro equipo va a revisar tu solicitud y te vamos a acompañar en los próximos pasos de tu trámite. Si tenés dudas, respondé este correo o escribinos por WhatsApp.",
  ];
  const cierre = "Gracias por confiar en nosotros.";

  const header = logo
    ? `<img src="${esc(logo)}" alt="${esc(orgName)}" height="48" style="display:block;margin:0 auto;max-height:48px;width:auto;border:0">`
    : `<span style="font-size:22px;font-weight:700;color:#ffffff">${esc(orgName)}</span>`;
  const html =
    `<!doctype html><html lang="es"><body style="margin:0;padding:24px 12px;background:${tint};font-family:Arial,Helvetica,sans-serif;color:${ink}">` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:12px;overflow:hidden">` +
    `<tr><td align="center" style="background:${primary};padding:24px 20px">${header}</td></tr>` +
    `<tr><td style="padding:28px 28px 8px">` +
    `<h1 style="margin:0 0 4px;font-size:22px;line-height:1.3;color:${primary}">${esc(titulo)}</h1>` +
    (tagline ? `<p style="margin:0 0 16px;font-size:13px;color:#666">${esc(tagline)}</p>` : `<div style="height:12px"></div>`) +
    `<p style="margin:0 0 14px;font-size:16px;line-height:1.5">${esc(saludo)}</p>` +
    parrafos.map((p) => `<p style="margin:0 0 14px;font-size:15px;line-height:1.6">${esc(p)}</p>`).join("") +
    `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:18px 0"><tr><td style="background:${tint};border-left:4px solid ${primary};padding:12px 16px;font-size:14px;line-height:1.5">` +
    `📎 <strong>declaracion-jurada-firmada.pdf</strong><br><span style="color:#666">Adjunto a este correo</span></td></tr></table>` +
    `<p style="margin:0 0 20px;font-size:15px">${esc(cierre)}</p>` +
    `<p style="margin:0 0 4px;font-size:15px">— Equipo de ${esc(orgName)}</p>` +
    `</td></tr>` +
    `<tr><td style="padding:16px 28px 24px;font-size:12px;color:#888">Tu información se trata con confidencialidad y respeto.${footer ? `<br>${PLATFORM_FOOTER}` : ""}</td></tr>` +
    `</table></body></html>`;
  const text = `${titulo}\n\n${saludo}\n\n${parrafos.join("\n\n")}\n\n${cierre}\n— Equipo de ${orgName}\n\nTu información se trata con confidencialidad y respeto.${footer ? `\n${PLATFORM_FOOTER}` : ""}`;
  return { subject, html, text };
}

/** Aviso obligatorio: la persona debe aceptar los términos en su cuenta de REPROCANN. Con la marca de la ONG; sin ella, versión simple. */
export function reprocannTermsEmail(i: { orgName: string; intro: string; steps: readonly string[]; platformFooter?: boolean; brand?: EmailBrand }): EmailContent {
  const orgName = safeOrgName(i.orgName);
  const footer = i.platformFooter ?? true;
  const subject = "Tu trámite REPROCANN no avanza hasta que aceptes los términos";
  const outro = "Cuando lo hagas, respondé este correo o escribinos por WhatsApp así seguimos con tu trámite.";
  const text = `${i.intro}\n\n${i.steps.map((t, n) => `${n + 1}. ${t}`).join("\n")}\n\n${outro}\n\n— Equipo de ${orgName}${footer ? `\n${PLATFORM_FOOTER}` : ""}`;
  const b = i.brand;
  if (!b) {
    return {
      subject,
      text,
      html: `<p><strong>${esc(i.intro)}</strong></p><ol>${i.steps.map((t) => `<li>${esc(t)}</li>`).join("")}</ol><p>${esc(outro)}</p><p>— ${esc(orgName)}</p>${footer ? `<p style="color:#666;font-size:12px">${PLATFORM_FOOTER}</p>` : ""}`,
    };
  }
  const c = (v: string, d: string) => (HEX.test(v) ? v : d);
  const primary = c(b.primary, "#2f5d46");
  const tint = c(b.tint, "#f3f7f4");
  const ink = c(b.ink, "#1f2a24");
  const logo = b.logoUrl && /^https?:\/\//i.test(b.logoUrl) ? b.logoUrl : null;
  const header = logo
    ? `<img src="${esc(logo)}" alt="${esc(orgName)}" height="64" style="display:block;margin:0 auto;max-height:64px;width:auto;border:0">`
    : `<span style="font-size:22px;font-weight:700;color:${primary}">${esc(orgName)}</span>`;
  const html =
    `<!doctype html><html lang="es"><body style="margin:0;padding:24px 12px;background:${tint};font-family:Arial,Helvetica,sans-serif;color:${ink}">` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:12px;overflow:hidden">` +
    `<tr><td align="center" style="background:#ffffff;border-bottom:4px solid ${primary};padding:24px 20px">${header}</td></tr>` +
    `<tr><td style="padding:28px 28px 8px">` +
    `<h1 style="margin:0 0 16px;font-size:22px;line-height:1.3;color:${primary}">${esc(subject)}</h1>` +
    `<div style="margin:0 0 20px;padding:12px 16px;background:${tint};border-left:4px solid ${primary};font-size:15px;line-height:1.5"><strong>Importante:</strong> ${esc(i.intro)}</div>` +
    `<ol style="margin:0 0 20px;padding-left:22px;font-size:15px;line-height:1.7">${i.steps.map((t) => `<li>${esc(t)}</li>`).join("")}</ol>` +
    `<p style="margin:0 0 14px;font-size:14px;line-height:1.5;color:#666">${esc(outro)}</p>` +
    `<p style="margin:0 0 4px;font-size:15px">— Equipo de ${esc(orgName)}</p>` +
    `</td></tr>` +
    `<tr><td style="padding:16px 28px 24px;font-size:12px;color:#888">${footer ? PLATFORM_FOOTER : "&nbsp;"}</td></tr>` +
    `</table></body></html>`;
  return { subject, html, text };
}
