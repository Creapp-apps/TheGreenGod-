import "server-only";
import { requestTenantDb } from "@/lib/tenant/request-db";
import { isRateLimited } from "./anti-abuso";

export type RateWindow = { limit: number; windowMs: number };
export type RateConfig = { ip?: RateWindow; identity?: RateWindow };

const MIN = 60 * 1000;
const DAY = 24 * 60 * MIN;
/**
 * Topes por tipo de acción. Criterio: ventanas CORTAS (la espera nunca pasa de unos minutos) y topes holgados para una persona real,
 * porque muchas personas comparten IP (redes móviles, familia, oficina). La protección fuerte contra abuso está en otras capas
 * (token de alta entropía, bloqueo del código tras 5 errores, topes diarios por ONG, honeypot); esto solo frena ráfagas.
 */
export const RATE = {
  /** Subida de documentos del trámite: varios archivos por persona más reintentos. */
  doc_web: { ip: { limit: 20, windowMs: 5 * MIN } },
  /** ¿Ya es socia? (chequeo al sacar turno). */
  socio_check: { ip: { limit: 10, windowMs: 10 * MIN } },
  /** Lo mismo desde el enlace de firma. */
  doc_firma: { ip: { limit: 20, windowMs: 5 * MIN } },
  /** Comprobante de pago (cada intento pasa por la IA). */
  proof: { ip: { limit: 12, windowMs: 10 * MIN } },
  /** Consulta de contacto. */
  lead: { ip: { limit: 8, windowMs: 10 * MIN }, identity: { limit: 3, windowMs: 10 * MIN } },
  /** Envío de la solicitud de asociación firmada. */
  asociacion: { ip: { limit: 8, windowMs: 10 * MIN }, identity: { limit: 3, windowMs: 10 * MIN } },
  /** Reserva de turno. */
  booking: { ip: { limit: 8, windowMs: 10 * MIN }, identity: { limit: 3, windowMs: 10 * MIN } },
  /** Código de vinculación del turno (por ticket). */
  linkcode: { ip: { limit: 10, windowMs: 10 * MIN }, identity: { limit: 5, windowMs: 10 * MIN } },
  /** Enlace de firma: lecturas y marcas baratas, protegidas por el token. Una sola pantalla hace varias seguidas. */
  asociacion_firma: { ip: { limit: 60, windowMs: 10 * MIN } },
  /** Portal del paciente: pedir código (por DNI) e ingresar. */
  paciente_codigo: { ip: { limit: 10, windowMs: 10 * MIN }, identity: { limit: 3, windowMs: 10 * MIN } },
  /** Tope diario: cada código sale por WhatsApp (Meta cobra por mensaje). Cuenta pedidos por DNI y por IP, exista o no el socio. */
  paciente_codigo_dia: { ip: { limit: 30, windowMs: DAY }, identity: { limit: 5, windowMs: DAY } },
  paciente_ingreso: { ip: { limit: 20, windowMs: 10 * MIN } },
} satisfies Record<string, RateConfig>;
export type RateKind = keyof typeof RATE;

/**
 * Tope de ráfagas por IP y/o identidad, con ventana deslizante, siempre POR ONG (getTenantDb agrega `tenant_id`; sin ONG resuelta lanza).
 * 0 = permitido (y registra el intento). > 0 = segundos hasta que se libere un lugar: es lo que la pantalla muestra como cuenta regresiva.
 * Un intento bloqueado no se registra (esperar no alarga la espera).
 */
export async function rateLimitWait(kind: RateKind, ipHash: string | null, identityHash: string | null = null): Promise<number> {
  const cfg: RateConfig = RATE[kind];
  const db = await requestTenantDb();
  const wait = async (col: "ip_hash" | "identity_hash", val: string, w: RateWindow) => {
    const since = new Date(Date.now() - w.windowMs).toISOString();
    const { data } = await db
      .from("public_submissions")
      .select("created_at")
      .eq("kind", kind)
      .eq(col, val)
      .gte("created_at", since)
      .order("created_at", { ascending: true });
    const rows = (data ?? []) as { created_at: string }[];
    if (!isRateLimited(rows.length, w.limit)) return 0;
    // Se libera un lugar cuando sale de la ventana el intento más viejo de los que cuentan.
    const blocking = Date.parse(rows[rows.length - w.limit]?.created_at ?? "");
    const ms = Number.isNaN(blocking) ? w.windowMs : blocking + w.windowMs - Date.now();
    return Math.max(1, Math.ceil(ms / 1000));
  };
  const [a, b] = await Promise.all([
    ipHash && cfg.ip ? wait("ip_hash", ipHash, cfg.ip) : 0,
    identityHash && cfg.identity ? wait("identity_hash", identityHash, cfg.identity) : 0,
  ]);
  const w = Math.max(a, b);
  if (w > 0) return w;
  await db.from("public_submissions").insert({ kind, ip_hash: ipHash, identity_hash: identityHash });
  return 0;
}
