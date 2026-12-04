import { GRAPH_BASE, IG_USER_ID, META_GRAPH_TOKEN } from "./config";
import { handleEvent } from "./receive";
import { fetchIgProfile } from "./ig-profile";
import { LEGACY_INTEGRATION_TENANT_ID } from "@/lib/tenant/constants";
import { getTenantDb } from "@/lib/tenant/db";

// Respaldo del webhook de Instagram: si Meta no empuja los mensajes, los traemos
// consultando la API de conversaciones. Cada mensaje se convierte al mismo payload
// que manda el webhook y entra por handleEvent (bandeja + bot); recordInbound
// deduplica por id, así que reprocesar la misma ventana es inocuo.

/** Solo mensajes de los últimos minutos: no rellenamos historial viejo. */
export const POLL_WINDOW_MS = 10 * 60_000;

export type IgApiMessage = {
  id: string;
  created_time: string;
  from?: { id?: string };
  message?: string;
};

/** "2026-12-02T00:00:10+0000" -> epoch ms (Date no siempre acepta el offset sin ':'). */
export function parseGraphTime(s: string): number {
  return new Date(s.replace(/([+-]\d{2})(\d{2})$/, "$1:$2")).getTime();
}

/** Mensajes entrantes (no nuestros), recientes y con texto, del más viejo al más nuevo. */
export function pickInbound(
  messages: IgApiMessage[],
  selfId: string,
  now: number,
): IgApiMessage[] {
  return messages
    .filter((m) => m.from?.id && m.from.id !== selfId && m.message)
    .filter((m) => {
      const t = parseGraphTime(m.created_time);
      return Number.isFinite(t) && now - t <= POLL_WINDOW_MS;
    })
    .sort((a, b) => parseGraphTime(a.created_time) - parseGraphTime(b.created_time));
}

export function toWebhookPayload(selfId: string, m: IgApiMessage) {
  return {
    object: "instagram",
    entry: [
      {
        id: selfId,
        messaging: [
          {
            sender: { id: m.from!.id },
            recipient: { id: selfId },
            timestamp: parseGraphTime(m.created_time),
            message: { mid: m.id, text: m.message },
          },
        ],
      },
    ],
  };
}

type ConversationsResponse = {
  data?: { messages?: { data?: IgApiMessage[] } }[];
  error?: { message?: string };
};

/** Trae y procesa los mensajes recientes. Devuelve cuántos mensajes procesó. */
export async function pollInstagram(now = Date.now()): Promise<number> {
  if (!META_GRAPH_TOKEN || !IG_USER_ID) return 0;
  const url = new URL(`${GRAPH_BASE}/${IG_USER_ID}/conversations`);
  url.searchParams.set("platform", "instagram");
  url.searchParams.set("limit", "15");
  url.searchParams.set("fields", "messages.limit(8){id,created_time,from,message}");
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${META_GRAPH_TOKEN}` },
  });
  const json = (await res.json().catch(() => ({}))) as ConversationsResponse;
  if (!res.ok) throw new Error(json.error?.message ?? `HTTP ${res.status}`);

  const all = (json.data ?? []).flatMap((c) => c.messages?.data ?? []);
  const fresh = pickInbound(all, IG_USER_ID, now);
  for (const m of fresh) {
    await handleEvent(LEGACY_INTEGRATION_TENANT_ID, toWebhookPayload(IG_USER_ID, m));
  }
  await backfillIgNames();
  return fresh.length;
}

/** Completa nombre/@usuario de conversaciones viejas (unas pocas por corrida). */
async function backfillIgNames(limit = 8): Promise<void> {
  // Hasta la Fase 5 el sondeo usa las credenciales de la ONG legada: solo toca sus conversaciones.
  const admin = getTenantDb(LEGACY_INTEGRATION_TENANT_ID);
  const { data } = await admin
    .from("conversations")
    .select("id, external_id")
    .eq("channel", "instagram")
    .is("contact_handle", null)
    .order("last_message_at", { ascending: false, nullsFirst: false })
    .limit(limit);
  for (const c of data ?? []) {
    const p = await fetchIgProfile(c.external_id);
    if (!p) continue;
    await admin
      .from("conversations")
      .update({ contact_name: p.name, contact_handle: p.username })
      .eq("id", c.id);
  }
}
