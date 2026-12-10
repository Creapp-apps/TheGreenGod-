import "server-only";
import { getBrandingForDocument } from "@/lib/brand/branding";
import { getMailer } from "@/lib/mail/mailer";
import { welcomeSignedEmail } from "@/lib/mail/templates";
import { buildDeclaracionPdf } from "./declaracion-pdf";

/** Lo que quedó firmado (la misma evidencia que se guarda en el lead). */
export type CopiaFirmada = {
  email: string;
  nombre: string;
  texto: string;
  firma: string;
  firmadaAt: string;
  version: string | null;
  hash: string;
};

/**
 * Manda al paciente el mail de bienvenida con la declaración jurada firmada en PDF adjunto.
 * Best-effort: nunca lanza ni cambia el resultado de la firma. No se loguean datos del paciente.
 * `tenantId` sale del cliente de datos de la ONG, nunca de input del usuario.
 */
export async function enviarCopiaFirmada(tenantId: string, c: CopiaFirmada): Promise<"sent" | "failed"> {
  try {
    const brand = await getBrandingForDocument(tenantId);
    const pdf = await buildDeclaracionPdf({
      orgName: brand.displayName,
      texto: c.texto,
      firma: c.firma,
      firmadaAt: c.firmadaAt,
      version: c.version,
      hash: c.hash,
    });
    const mail = welcomeSignedEmail({
      nombre: c.nombre,
      orgName: brand.displayName,
      tagline: brand.tagline,
      logoUrl: brand.logoWordmarkUrl ?? brand.logoMarkUrl,
      primary: brand.palette.primary,
      tint: brand.palette.tint,
      ink: brand.palette.ink,
    });
    const { ok } = await getMailer().send({
      to: c.email,
      fromName: brand.displayName,
      ...mail,
      attachments: [{ filename: "declaracion-jurada-firmada.pdf", content: pdf, contentType: "application/pdf" }],
    });
    if (!ok) console.error("[asociacion] no se pudo enviar la copia firmada por mail");
    return ok ? "sent" : "failed";
  } catch {
    console.error("[asociacion] no se pudo enviar la copia firmada por mail");
    return "failed";
  }
}
