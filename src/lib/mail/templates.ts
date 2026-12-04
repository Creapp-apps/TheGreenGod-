// Plantillas de mail en es-AR (voseo). Solo llevan el nombre de la ONG y un enlace de un solo uso.
export type EmailInput = { orgName: string; link: string; expiresHours: number };
export type EmailContent = { subject: string; html: string; text: string };

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

function build(subject: string, intro: string, cta: string, { orgName, link, expiresHours }: EmailInput): EmailContent {
  // El href solo admite http(s): evita esquemas como javascript: o data:.
  if (!/^https?:\/\//i.test(link)) throw new Error("template: link inválido (solo http/https)");
  const vence = `El enlace es de un solo uso y vence en ${expiresHours} ${expiresHours === 1 ? "hora" : "horas"}.`;
  const ignorar = "Si no lo esperabas, ignorá este mensaje.";
  return {
    subject,
    text: `${intro}\n\n${cta}: ${link}\n\n${vence}\n${ignorar}\n\n— ${orgName}`,
    html: `<p>${esc(intro)}</p><p><a href="${esc(link)}">${esc(cta)}</a></p><p>${esc(vence)}<br>${esc(ignorar)}</p><p>— ${esc(orgName)}</p>`,
  };
}

export function inviteEmail(i: EmailInput): EmailContent {
  return build(
    `Te invitaron a ${i.orgName}`,
    `Te invitaron a sumarte al equipo de ${i.orgName}. Creá tu contraseña para empezar.`,
    "Aceptar la invitación",
    i,
  );
}

export function resetEmail(i: EmailInput): EmailContent {
  return build(
    `Restablecé tu contraseña de ${i.orgName}`,
    `Pediste restablecer tu contraseña en ${i.orgName}. Elegí una nueva desde este enlace.`,
    "Restablecer la contraseña",
    i,
  );
}
