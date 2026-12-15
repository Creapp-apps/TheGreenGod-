import { createHash } from "node:crypto";

// Lógica pura de la compuerta del portal de ingreso (sin base de datos): el proxy le pasa el estado de la ONG y el
// token del dispositivo, y ella decide si pasa o a dónde se redirige. Vive aparte para poder probarla sin Next.

export type PortalMode = "off" | "open" | "paused" | "locked";
/** Tope de ingresos configurable: la escena 3D dibuja un farol por ingreso. */
export const ACCESS_CAPACITY_MAX = 60;

export const PORTAL_MODES: readonly PortalMode[] = ["off", "open", "paused", "locked"];

export type GateSnapshot = { mode: PortalMode; capacity: number; tokenHashes: ReadonlySet<string> };
export type GateDecision = { kind: "pass" } | { kind: "redirect"; to: string };

/** Cookie del dispositivo con el ingreso: un token aleatorio de 256 bits (solo su hash queda en la base). */
export const PORTAL_COOKIE = "tgg_ingreso";
/** Cookie corta con el nombre, para pre-llenar /asociarme. */
export const PORTAL_NAME_COOKIE = "tgg_ingreso_nombre";

// Rutas que la compuerta nunca bloquea: el portal mismo, el panel y la cuenta, la API y las páginas legales.
const EXEMPT = ["/admin", "/plataforma", "/login", "/recuperar", "/invitacion", "/acceso-denegado", "/api", "/.well-known", "/paciente", "/privacidad", "/terminos", "/eliminar-datos", "/manifest.webmanifest"];
const under = (path: string, prefix: string) => path === prefix || path.startsWith(`${prefix}/`);

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function hasValidToken(snapshot: GateSnapshot, token: string | null | undefined): boolean {
  return !!token && snapshot.tokenHashes.has(hashToken(token));
}

/** `preview`: el administrador mira el portal (?vista=1) sin que lo redirijan. */
export function decideGate(path: string, snapshot: GateSnapshot, token: string | null | undefined, preview = false): GateDecision {
  if (EXEMPT.some((p) => under(path, p))) return { kind: "pass" };
  const valid = hasValidToken(snapshot, token);

  if (under(path, "/portal")) {
    if (preview) return { kind: "pass" };
    if (snapshot.mode === "off") return { kind: "redirect", to: "/" };
    if (snapshot.mode === "locked") return { kind: "pass" };
    return valid ? { kind: "redirect", to: "/asociarme" } : { kind: "pass" };
  }

  if (snapshot.mode === "off") return { kind: "pass" };
  if (snapshot.mode === "locked") return { kind: "redirect", to: "/portal" };
  return valid ? { kind: "pass" } : { kind: "redirect", to: "/portal" };
}
