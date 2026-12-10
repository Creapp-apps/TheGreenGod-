import "server-only";
import { isAlias } from "@/lib/identity/alias";
import { createResendMailer } from "./resend";

export type MailAttachment = { filename: string; content: Uint8Array; contentType: string };
export type MailMessage = { to: string; subject: string; html: string; text: string; fromName: string; attachments?: MailAttachment[] };
export interface Mailer {
  send(m: MailMessage): Promise<{ ok: boolean }>;
}

const outbox: MailMessage[] = [];
/** SOLO PARA TESTS: mails "enviados" por el ConsoleMailer. No usar en código de la app. */
export const getOutbox = (): readonly MailMessage[] => outbox;
/** SOLO PARA TESTS: vacía el outbox. */
export const clearOutbox = () => {
  outbox.length = 0;
};

/** Desarrollo sin RESEND_API_KEY: guarda en memoria y loguea el contenido (con el enlace). */
const consoleMailer: Mailer = {
  async send(m) {
    if (isAlias(m.to)) {
      console.error("[mail] destinatario alias rechazado");
      return { ok: false };
    }
    outbox.push(m);
    console.info(`[mail:dev] a ${m.to} — ${m.subject}\n${m.text}`);
    return { ok: true };
  },
};

/** Producción sin RESEND_API_KEY: no manda ni loguea el enlace; el flujo informa el fallo. */
const unconfiguredMailer: Mailer = {
  async send() {
    console.error("[mail] falta RESEND_API_KEY: no se envió el mail");
    return { ok: false };
  },
};

// El gate es NODE_ENV === "production": staging debe correr con NODE_ENV=production, si no cae en consola.
export function getMailer(): Mailer {
  const key = process.env.RESEND_API_KEY;
  if (key) return createResendMailer(key);
  return process.env.NODE_ENV === "production" ? unconfiguredMailer : consoleMailer;
}
