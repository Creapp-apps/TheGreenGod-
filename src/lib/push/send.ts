import "server-only";
import { getTenantDb } from "@/lib/tenant/db";
import { loadSubs, saveSubs, type PushSub } from "./store";
import { pushKindsFor, type PushKind } from "./kinds";
import { normalizeRole } from "@/lib/auth/permissions";

export type PushPayload = { title: string; body: string; url: string; tag?: string };

/** ¿Está configurado el envío (claves VAPID en el entorno)? */
export const pushConfigured = (): boolean =>
  !!(process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY && process.env.VAPID_SUBJECT);

/** Envía a un dispositivo. Devuelve "gone" si el navegador ya no lo acepta (hay que borrarlo). */
export async function sendToSub(sub: PushSub, payload: PushPayload): Promise<"ok" | "gone" | "error"> {
  if (!pushConfigured()) {
    console.error("[push] faltan variables VAPID en el entorno");
    return "error";
  }
  try {
    // web-push es CommonJS: según el empaquetado, la API llega en `default` o directo en el módulo.
    const mod = await import("web-push");
    const webpush = mod.default ?? (mod as unknown as typeof mod.default);
    webpush.setVapidDetails(process.env.VAPID_SUBJECT!, process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY!, process.env.VAPID_PRIVATE_KEY!);
    await webpush.sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, JSON.stringify(payload), { TTL: 3600, timeout: 5000 });
    return "ok";
  } catch (e) {
    const code = (e as { statusCode?: number }).statusCode;
    // Diagnóstico sin datos de nadie: código HTTP del servicio de push o el motivo de configuración (claves/asunto VAPID inválidos).
    console.error("[push] envío falló", code ?? "sin-codigo", e instanceof Error ? e.message.slice(0, 160) : "error");
    return code === 404 || code === 410 ? "gone" : "error";
  }
}

/**
 * Avisa a quienes lo activaron para este tipo de evento. Mejor esfuerzo: nunca lanza (un aviso que falla no puede
 * romper el webhook, el bot ni la reserva). Sin claves VAPID no hace nada. El contenido de los mensajes NO viaja en el
 * aviso (se ve en la pantalla bloqueada): solo quién escribió y por qué canal.
 * Turnos: el médico solo recibe los de su propia agenda (`doctorId`).
 */
export async function notifyPush(tenantId: string, kind: PushKind, payload: PushPayload, opts?: { doctorId?: string; userIds?: string[] }): Promise<void> {
  if (!pushConfigured() || !tenantId) return;
  try {
    const db = getTenantDb(tenantId);
    const subs = await loadSubs(db);
    const only = opts?.userIds ? new Set(opts.userIds) : null;
    const wanted = subs.filter((s) => s.prefs[kind] && (!only || only.has(s.userId)));
    if (wanted.length === 0) {
      console.warn(`[push] ${kind}: sin dispositivos con este aviso activado (registrados: ${subs.length})`);
      return;
    }
    const ids = [...new Set(wanted.map((s) => s.userId))];
    const { data: profiles } = await db.from("profiles").select("id,role,active,doctor_id").in("id", ids);
    const byId = new Map((profiles ?? []).map((p) => [p.id, p]));
    const targets = wanted.filter((s) => {
      const p = byId.get(s.userId);
      if (!p || !p.active) return false;
      const role = normalizeRole(p.role);
      if (!role || !pushKindsFor(role).includes(kind)) return false;
      return (kind !== "turno" && kind !== "control") || role !== "medico" || (!!opts?.doctorId && p.doctor_id === opts.doctorId);
    });
    const results = await Promise.all(targets.map(async (s) => [s, await sendToSub(s, payload)] as const));
    // Diagnóstico sin datos de nadie: cuántos lo pedían, cuántos pasaron el filtro de rol/ficha y cuántos se enviaron.
    console.info(`[push] ${kind}: pedido por ${wanted.length}, destinatarios ${targets.length}, enviados ${results.filter(([, r]) => r === "ok").length}`);
    const gone = new Set(results.filter(([, r]) => r === "gone").map(([s]) => s.endpoint));
    if (gone.size > 0) await saveSubs(db, subs.filter((s) => !gone.has(s.endpoint)));
  } catch (e) {
    console.error("[push] notifyPush falló", e instanceof Error ? e.message : "error");
  }
}
