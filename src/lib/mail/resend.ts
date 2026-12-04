import type { Mailer } from "./mailer";

/** Mailer sobre la API de Resend, con fetch nativo (sin dependencias). Nunca lanza: devuelve ok:false. */
export function createResendMailer(apiKey: string): Mailer {
  return {
    async send(m) {
      const mailFrom = process.env.MAIL_FROM;
      if (!mailFrom) {
        console.error("[mail] falta MAIL_FROM");
        return { ok: false };
      }
      try {
        const res = await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
          body: JSON.stringify({
            from: `${m.fromName} <${mailFrom}>`,
            to: m.to,
            subject: m.subject,
            html: m.html,
            text: m.text,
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
