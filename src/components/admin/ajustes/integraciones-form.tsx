"use client";

import { useId, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { disconnectMeta, rotateMetaWebhookKey, saveMetaIntegration, type IntegrationActionResult } from "@/app/admin/ajustes/integraciones/actions";

// Los secretos nunca llegan acá: solo sus últimos 4 , armados en el servidor. Los campos de secreto
// arrancan vacíos; dejarlos vacíos conserva lo guardado. Los ids públicos sí se muestran para poder corregirlos.

export type IntegrationStatusView = "connected" | "disconnected" | "error";
export type IntegrationesInitial = {
  status: IntegrationStatusView | "none";
  lastOkAt: string | null;
  lastErrorAt: string | null;
  secretHints: Partial<Record<"appSecret" | "verifyToken" | "graphToken", string>>;
  identifiers: { phoneNumberId: string; igUserId: string; pageId: string; wabaId: string; chatNumber: string };
  webhookUrl: string | null;
  /** Hay fila guardada (aunque la URL no se haya podido armar). */
  hasIntegration: boolean;
  usage: { label: string; monthTotal: number; limit: number | null }[];
};

const STATUS_TEXT: Record<IntegrationesInitial["status"], string> = {
  connected: "Conectada",
  disconnected: "Desconectada",
  error: "Con error",
  none: "Sin configurar",
};
const STATUS_HELP: Record<IntegrationesInitial["status"], string> = {
  connected: "Los mensajes de WhatsApp e Instagram de tu organización se reciben y se responden con estas credenciales.",
  disconnected: "Faltan credenciales. Completá el App Secret, el token de verificación y el token de acceso para conectar.",
  error: "No pudimos usar las credenciales guardadas. Cargalas de nuevo (las tres) para reemplazarlas.",
  none: "Todavía no cargaste las credenciales de Meta.",
};

const fmt = (iso: string | null) => (iso ? new Intl.DateTimeFormat("es-AR", { dateStyle: "short", timeStyle: "short" }).format(new Date(iso)) : "Nunca");
const num = new Intl.NumberFormat("es-AR");

const input =
  "w-full rounded-md border border-neutral-300 bg-white px-3 py-2 text-sm outline-none transition-[border-color,box-shadow] hover:border-neutral-400 focus:border-neutral-900 focus:ring-3 focus:ring-neutral-900/10";
const btn =
  "rounded-md border border-neutral-300 bg-white px-3 py-1.5 text-sm font-medium text-neutral-800 hover:bg-neutral-50 disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-emerald-600";
const btnPrimary =
  "inline-flex items-center gap-2 rounded-md bg-neutral-900 px-4 py-2 text-sm font-medium text-white hover:bg-neutral-800 disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-emerald-600";

const SECRETS = [
  { key: "appSecret", label: "App Secret", hint: "Lo encontrás en tu app de Meta, en Configuración → Básica. Firma los mensajes que nos manda Meta." },
  { key: "verifyToken", label: "Token de verificación", hint: "Una frase que elegís vos. Es la misma que pegás en Meta al registrar el webhook." },
  { key: "graphToken", label: "Token de acceso", hint: "El token permanente de tu usuario del sistema. Con este enviamos los mensajes." },
] as const;

const IDS = [
  { key: "phoneNumberId", label: "ID del número de WhatsApp", hint: "En Meta, WhatsApp → Configuración de la API." },
  { key: "wabaId", label: "ID de la cuenta de WhatsApp Business", hint: "Opcional. Aparece junto al ID del número." },
  { key: "pageId", label: "ID de la página de Facebook", hint: "Opcional. Para recibir mensajes de la página." },
  { key: "igUserId", label: "ID de la cuenta de Instagram", hint: "Opcional. Para sincronizar publicaciones y mensajes." },
  { key: "chatNumber", label: "Número de WhatsApp para el chat", hint: "Con código de país, solo números. Es el que se abre desde el botón de chat del sitio. Ejemplo: 5491155551234." },
] as const;

export function IntegracionesForm({ initial }: { initial: IntegrationesInitial }) {
  const uid = useId();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [secrets, setSecrets] = useState({ appSecret: "", verifyToken: "", graphToken: "" });
  const [ids, setIds] = useState(initial.identifiers);
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  const run = (fn: () => Promise<IntegrationActionResult>, okText: string, after?: () => void) =>
    startTransition(async () => {
      setMessage(null);
      const r = await fn();
      if (r.ok) {
        setMessage({ kind: "ok", text: okText });
        after?.();
        router.refresh();
      } else setMessage({ kind: "error", text: r.error });
    });

  const save = () =>
    run(
      () => saveMetaIntegration({ ...secrets, ...ids }),
      "Listo, guardamos los cambios.",
      () => setSecrets({ appSecret: "", verifyToken: "", graphToken: "" }),
    );

  const status = initial.status;
  return (
    <div className="space-y-6">
      <section aria-labelledby={`${uid}-estado`} className="space-y-1 rounded-lg border border-neutral-200 p-4">
        <h3 id={`${uid}-estado`} className="text-sm font-semibold">
          Meta (WhatsApp e Instagram): <span data-status={status}>{STATUS_TEXT[status]}</span>
        </h3>
        <p className="text-sm text-neutral-600">{STATUS_HELP[status]}</p>
        <p className="text-xs text-neutral-500">
          Último mensaje recibido: {fmt(initial.lastOkAt)} · Último error: {fmt(initial.lastErrorAt)}
        </p>
      </section>

      <section aria-labelledby={`${uid}-webhook`} className="space-y-2 rounded-lg border border-neutral-200 p-4">
        <h3 id={`${uid}-webhook`} className="text-sm font-semibold">Webhook para pegar en Meta</h3>
        {initial.webhookUrl ? (
          <>
            <p className="text-sm text-neutral-600">
              En tu app de Meta, en Webhooks, pegá esta URL y el token de verificación que cargaste abajo (no lo mostramos por seguridad).
            </p>
            <input readOnly aria-label="URL del webhook" className={`${input} font-mono text-xs`} value={initial.webhookUrl} />
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                className={btn}
                disabled={pending}
                onClick={() => {
                  if (window.confirm("La URL actual deja de funcionar. Vas a tener que pegar la nueva en Meta. ¿Seguimos?"))
                    run(() => rotateMetaWebhookKey(), "Generamos una URL nueva. Pegala en Meta para seguir recibiendo mensajes.");
                }}
              >
                Generar URL nueva
              </button>
              <span className="text-xs text-neutral-500">Usalo solo si sospechás que la URL se filtró.</span>
            </div>
          </>
        ) : initial.hasIntegration ? (
          <p className="text-sm text-neutral-600">No pudimos armar la URL ahora. Probá de nuevo en un momento.</p>
        ) : (
          <p className="text-sm text-neutral-600">Guardá las credenciales para que te mostremos la URL del webhook.</p>
        )}
      </section>

      <form
        className="space-y-6"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <section aria-labelledby={`${uid}-secretos`} className="space-y-4 rounded-lg border border-neutral-200 p-4">
          <div>
            <h3 id={`${uid}-secretos`} className="text-sm font-semibold">Credenciales</h3>
            <p className="text-sm text-neutral-500">Por seguridad no las mostramos. Si dejás un campo vacío, se mantiene lo que ya guardaste.</p>
          </div>
          {SECRETS.map(({ key, label, hint }) => {
            const saved = initial.secretHints[key];
            return (
              <div key={key} className="space-y-1">
                <label htmlFor={`${uid}-${key}`} className="text-sm font-medium">{label}</label>
                <input
                  id={`${uid}-${key}`}
                  type="password"
                  autoComplete="off"
                  spellCheck={false}
                  className={input}
                  value={secrets[key]}
                  placeholder={saved ? `Guardado: ••••${saved === "••••" ? "" : saved}` : "Pegá el valor acá"}
                  onChange={(e) => setSecrets((s) => ({ ...s, [key]: e.target.value }))}
                />
                <p className="text-xs text-neutral-500">{hint}</p>
              </div>
            );
          })}
        </section>

        <section aria-labelledby={`${uid}-ids`} className="space-y-4 rounded-lg border border-neutral-200 p-4">
          <h3 id={`${uid}-ids`} className="text-sm font-semibold">Identificadores</h3>
          {IDS.map(({ key, label, hint }) => (
            <div key={key} className="space-y-1">
              <label htmlFor={`${uid}-${key}`} className="text-sm font-medium">{label}</label>
              <input
                id={`${uid}-${key}`}
                inputMode="numeric"
                autoComplete="off"
                className={input}
                value={ids[key]}
                onChange={(e) => setIds((s) => ({ ...s, [key]: e.target.value }))}
              />
              <p className="text-xs text-neutral-500">{hint}</p>
            </div>
          ))}
        </section>

        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" className={btnPrimary} disabled={pending}>
            {pending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null}
            Guardar
          </button>
          {status === "connected" || status === "error" ? (
            <button
              type="button"
              className={btn}
              disabled={pending}
              onClick={() => {
                if (window.confirm("Vamos a borrar las credenciales guardadas y el bot deja de responder. ¿Desconectamos?"))
                  run(() => disconnectMeta(), "Desconectamos Meta. Cuando quieras, cargá las credenciales de nuevo.");
              }}
            >
              Desconectar
            </button>
          ) : null}
          <p role="status" aria-live="polite" className={message?.kind === "error" ? "text-sm text-red-700" : "text-sm text-emerald-700"}>
            {message?.text}
          </p>
        </div>
      </form>

      <section aria-labelledby={`${uid}-uso`} className="space-y-2 rounded-lg border border-neutral-200 p-4">
        <h3 id={`${uid}-uso`} className="text-sm font-semibold">Consumo de este mes</h3>
        <ul className="space-y-1 text-sm text-neutral-700">
          {initial.usage.map((u) => (
            <li key={u.label}>
              {u.label}: <strong>{num.format(u.monthTotal)}</strong>
              {u.limit !== null ? ` de ${num.format(u.limit)}` : ""}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
