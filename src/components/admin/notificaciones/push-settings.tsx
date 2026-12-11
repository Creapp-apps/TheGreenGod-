"use client";

import { useCallback, useEffect, useState, useTransition } from "react";
import { Bell, BellOff } from "lucide-react";
import { EMPTY_PREFS, PUSH_KIND_COPY, type PushKind, type PushPrefs } from "@/lib/push/kinds";
import { getPushState, removePushSubscription, savePushSubscription, sendTestPush } from "@/app/admin/notificaciones/actions";

type Support = "checking" | "unsupported" | "ios-install" | "denied" | "ready";

function urlBase64ToUint8Array(b64: string): Uint8Array<ArrayBuffer> {
  const pad = "=".repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

const ERRORS: Record<string, string> = {
  no_configurado: "Las notificaciones todavía no están configuradas en el servidor.",
  error_guardar: "No se pudo guardar. Probá de nuevo.",
  dispositivo_vencido: "Este dispositivo ya no recibe avisos. Desactivalos y volvé a activarlos.",
  error_envio: "No se pudo enviar el aviso de prueba.",
};

export function PushSettings({ kinds, vapidKey }: { kinds: PushKind[]; vapidKey: string }) {
  const [support, setSupport] = useState<Support>("checking");
  const [endpoint, setEndpoint] = useState<string | null>(null);
  const [prefs, setPrefs] = useState<PushPrefs | null>(null);
  const [configured, setConfigured] = useState(true);
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const refresh = useCallback(async () => {
    if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
      // iPhone: los avisos solo existen con la app agregada a la pantalla de inicio.
      const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
      setSupport(ios ? "ios-install" : "unsupported");
      return;
    }
    if (Notification.permission === "denied") setSupport("denied");
    else setSupport("ready");
    const reg = await navigator.serviceWorker.getRegistration("/");
    const sub = await reg?.pushManager.getSubscription();
    setEndpoint(sub?.endpoint ?? null);
    const st = await getPushState(sub?.endpoint ?? null);
    setConfigured(st.configured);
    setPrefs(st.prefs);
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- lectura inicial del estado del navegador
    void refresh();
  }, [refresh]);

  function enable() {
    setMsg(null);
    start(async () => {
      try {
        if ((await Notification.requestPermission()) !== "granted") {
          setSupport("denied");
          return;
        }
        const reg = (await navigator.serviceWorker.getRegistration("/")) ?? (await navigator.serviceWorker.register("/sw.js", { scope: "/" }));
        await navigator.serviceWorker.ready;
        const sub =
          (await reg.pushManager.getSubscription()) ??
          (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(vapidKey) }));
        const json = sub.toJSON();
        const initial = Object.fromEntries(kinds.map((k) => [k, true])) as Partial<PushPrefs>;
        const next: PushPrefs = { ...EMPTY_PREFS, ...initial };
        const r = await savePushSubscription({ endpoint: sub.endpoint, p256dh: json.keys?.p256dh ?? "", auth: json.keys?.auth ?? "" }, next);
        if (!r.ok) return setMsg(ERRORS[r.error ?? ""] ?? "No se pudo activar.");
        setEndpoint(sub.endpoint);
        setPrefs(next);
      } catch {
        setMsg("No se pudo activar en este dispositivo.");
      }
    });
  }

  function disable() {
    setMsg(null);
    start(async () => {
      const reg = await navigator.serviceWorker.getRegistration("/");
      const sub = await reg?.pushManager.getSubscription();
      if (sub) {
        await removePushSubscription(sub.endpoint);
        await sub.unsubscribe().catch(() => false);
      }
      setEndpoint(null);
      setPrefs(null);
    });
  }

  function toggle(k: PushKind) {
    if (!endpoint || !prefs) return;
    const next = { ...prefs, [k]: !prefs[k] };
    setPrefs(next);
    start(async () => {
      const reg = await navigator.serviceWorker.getRegistration("/");
      const sub = await reg?.pushManager.getSubscription();
      const json = sub?.toJSON();
      if (!sub || !json?.keys) return;
      const r = await savePushSubscription({ endpoint: sub.endpoint, p256dh: json.keys.p256dh ?? "", auth: json.keys.auth ?? "" }, next);
      if (!r.ok) {
        setPrefs(prefs);
        setMsg(ERRORS[r.error ?? ""] ?? "No se pudo guardar.");
      }
    });
  }

  function test() {
    if (!endpoint) return;
    setMsg(null);
    start(async () => {
      const r = await sendTestPush(endpoint);
      setMsg(r.ok ? "Listo: te mandamos un aviso de prueba." : (ERRORS[r.error ?? ""] ?? "No se pudo enviar."));
    });
  }

  if (kinds.length === 0) {
    return <p className="rounded-lg border border-neutral-200 p-4 text-sm text-neutral-600">Tu rol no tiene avisos disponibles por ahora.</p>;
  }
  if (support === "checking") return <p className="text-sm text-neutral-500">Revisando este dispositivo…</p>;
  if (support === "unsupported") return <p className="rounded-lg border border-neutral-200 p-4 text-sm text-neutral-600">Este navegador no admite notificaciones. Probá con Chrome, Edge, Firefox o Safari actualizado.</p>;
  if (support === "ios-install") {
    return (
      <p className="rounded-lg border border-neutral-200 p-4 text-sm text-neutral-600">
        En iPhone los avisos funcionan con la app instalada: tocá Compartir → «Agregar a inicio», abrí la app desde el ícono y volvé a esta pantalla.
      </p>
    );
  }
  if (support === "denied") {
    return <p className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">Bloqueaste las notificaciones de este sitio. Habilitalas desde los ajustes del navegador o del teléfono y volvé a esta pantalla.</p>;
  }

  const active = !!endpoint && !!prefs;
  return (
    <div className="space-y-4">
      {!configured && <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">El servidor todavía no tiene configuradas las claves de notificaciones. Avisale a quien administra la plataforma.</p>}
      <div className="flex flex-wrap items-center gap-3 rounded-lg border border-neutral-200 p-4">
        {active ? <Bell className="size-5 text-emerald-700" /> : <BellOff className="size-5 text-neutral-400" />}
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium">{active ? "Activadas en este dispositivo" : "Desactivadas en este dispositivo"}</p>
        </div>
        {active ? (
          <div className="flex gap-2">
            <button type="button" onClick={test} disabled={pending} className="rounded-md border border-neutral-300 px-3 py-1.5 text-sm hover:bg-neutral-50 disabled:opacity-50">Probar</button>
            <button type="button" onClick={disable} disabled={pending} className="rounded-md border border-neutral-300 px-3 py-1.5 text-sm hover:bg-neutral-50 disabled:opacity-50">Desactivar</button>
          </div>
        ) : (
          <button type="button" onClick={enable} disabled={pending || !configured} className="rounded-md bg-neutral-900 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50">Activar en este dispositivo</button>
        )}
      </div>
      {active && (
        <ul className="divide-y divide-neutral-200 rounded-lg border border-neutral-200">
          {kinds.map((k) => (
            <li key={k} className="flex items-center gap-3 p-4">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">{PUSH_KIND_COPY[k].label}</p>
                <p className="text-xs text-neutral-500">{PUSH_KIND_COPY[k].hint}</p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={prefs![k]}
                aria-label={PUSH_KIND_COPY[k].label}
                onClick={() => toggle(k)}
                disabled={pending}
                className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${prefs![k] ? "bg-emerald-600" : "bg-neutral-300"}`}
              >
                <span className={`absolute top-0.5 size-5 rounded-full bg-white shadow transition-all ${prefs![k] ? "left-[22px]" : "left-0.5"}`} />
              </button>
            </li>
          ))}
        </ul>
      )}
      {msg && <p role="status" className="text-sm text-neutral-700">{msg}</p>}
    </div>
  );
}
