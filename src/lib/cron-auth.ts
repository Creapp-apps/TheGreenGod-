import { timingSafeEqual } from "node:crypto";

/** Vercel Cron llama con `Authorization: Bearer ${CRON_SECRET}`. Falla cerrado y compara en tiempo constante. */
export function isCronAuthorized(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const header = request.headers.get("authorization") ?? "";
  const a = Buffer.from(header);
  const b = Buffer.from(`Bearer ${secret}`);
  return a.length === b.length && timingSafeEqual(a, b);
}
