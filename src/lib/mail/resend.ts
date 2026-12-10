import "server-only";
import { isAlias } from "@/lib/identity/alias";
import { sanitizeMetaText } from "@/lib/brand/sanitize";
import type { Mailer } from "./mailer";

// Saca del nombre visible todo lo que podría romper el encabezado From (inyección de destinatarios o líneas).
const safeName = (n: string) => sanitizeMetaText(n.replace(/[<>",;@:]/g, ""), 80);

/** Mailer sobre la API de Resend, con fetch nativo (sin dependencias). Nunca lanza: devuelve ok:false. */
export function createResendMailer(apiKey: string): Mailer {
  return {
    async send(m) {
      // Un alias interno (@*.id.miong.invalid) no es una casilla real: nunca se envía ni se loguea.
      if (isAlias(m.to)) {
        console.error("[mail] destinatario alias rechazado");
        return { ok: false };
      }
      const mailFrom = process.env.MAIL_FROM;
      if (!mailFrom) {
        console.error("[mail] falta MAIL_FROM");
        return { ok: false };
      }
      try {
        const name = safeName(m.fromName);
        const res = await fetch("https://api.resend.com/emails", {
          method: "POST",
          signal: AbortSignal.timeout(8000),
          headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
          body: JSON.stringify({
            from: name ? `${name} <${mailFrom}>` : mailFrom,
            to: m.to,
            subject: m.subject,
            html: m.html,
            text: m.text,
            ...(m.attachments?.length
              ? { attachments: m.attachments.map((a) => ({ filename: a.filename, content: Buffer.from(a.content).toString("base64"), content_type: a.contentType })) }
              : {}),
          }),
        });
        if (!res.ok) {
          console.error(`[mail] Resend respondió ${res.status}`);
          return { ok: false };
        }
        return { ok: true };
      } catch {
        console.error("[mail] fallo de red al llamar a Resend");
        return { ok: false };
      }
    },
  };
}
