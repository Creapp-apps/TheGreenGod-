import "server-only";
import { headers } from "next/headers";
import { hashId } from "./anti-abuso";

/**
 * x-forwarded-for es confiable en Vercel (lo setea la plataforma) pero es
 * spoofeable en otros entornos; por eso se prefiere x-real-ip / x-vercel-forwarded-for
 * si están presentes (los pone la plataforma).
 */
export async function clientIpHash(): Promise<string | null> {
  const h = await headers();
  const raw =
    h.get("x-vercel-forwarded-for")?.split(",")[0]?.trim() ||
    h.get("x-real-ip")?.trim() ||
    h.get("x-forwarded-for")?.split(",")[0]?.trim();
  return raw ? hashId(raw) : null;
}
