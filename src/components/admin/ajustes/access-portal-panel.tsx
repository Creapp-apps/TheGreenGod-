"use client";

import { SuccessFlash } from "@/components/admin/ui/success-flash";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { releaseAccessEntry, saveAccessSettings } from "@/app/admin/ajustes/ingreso/actions";
import type { PortalMode } from "@/lib/portal/gate";
import type { AdminState } from "@/lib/portal/store";

const MODES: { value: PortalMode; title: string; text: string }[] = [
  { value: "off", title: "Sitio abierto", text: "Sin portal: cualquiera entra al sitio público." },
  { value: "open", title: "Portal con cupo", text: "Cada visitante gasta un ingreso con su nombre hasta completar el cupo." },
  { value: "paused", title: "Ingresos en pausa", text: "No se abren ingresos nuevos. Quienes ya ingresaron siguen entrando." },
  { value: "locked", title: "Acceso cerrado", text: "Bloqueo temporal: nadie entra al sitio público, ni quienes ya ingresaron, hasta que lo reabras." },
];

const fmt = new Intl.DateTimeFormat("es-AR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Argentina/Buenos_Aires" });

export function AccessPortalPanel({ initial, capacityMax }: { initial: AdminState; capacityMax: number }) {
  const router = useRouter();
  const [mode, setMode] = useState<PortalMode>(initial.mode);
  const [capacity, setCapacity] = useState(String(initial.capacity));
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const cap = Number(capacity);
  const dirty = mode !== initial.mode || cap !== initial.capacity;
  const taken = initial.entries.length;

  function save() {
    setMsg(null);
    if (!Number.isInteger(cap) || cap < 1 || cap > capacityMax) return setMsg({ ok: false, text: `La cantidad de ingresos va de 1 a ${capacityMax}.` });
    start(async () => {
      const r = await saveAccessSettings({ mode, capacity: cap });
      if (r.ok) {
        setMsg({ ok: true, text: "Guardado. El cambio se aplica al sitio en unos segundos." });
        router.refresh();
      } else if (r.error === "ocupados") setMsg({ ok: false, text: `Hay un ingreso ocupado con el número ${r.maxSeq}: liberalo antes de bajar la cantidad por debajo de ${r.maxSeq}.` });
      else setMsg({ ok: false, text: r.error === "invalido" ? "Revisá los valores." : "No se pudo guardar. Probá de nuevo." });
    });
  }

  function release(id: string, name: string) {
    if (!window.confirm(`¿Liberar el ingreso de ${name}? Va a perder el acceso y el cupo queda disponible.`)) return;
    start(async () => {
      const r = await releaseAccessEntry(id);
      setMsg(r.ok ? { ok: true, text: "Ingreso liberado." } : { ok: false, text: "No se pudo liberar." });
      if (r.ok) router.refresh();
    });
  }

  return (
    <div className="space-y-6">
      <fieldset className="space-y-2" disabled={pending}>
        <legend className="mb-1 text-xs font-medium text-neutral-600">Estado del sitio</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {MODES.map((m) => (
            <label
              key={m.value}
              className={`cursor-pointer rounded-lg border p-3 text-sm transition-colors ${mode === m.value ? "border-neutral-900 bg-neutral-50 ring-1 ring-neutral-900" : "border-neutral-200 hover:border-neutral-400"}`}
            >
              <input type="radio" name="mode" value={m.value} checked={mode === m.value} onChange={() => setMode(m.value)} className="sr-only" />
              <span className="block font-medium">{m.title}</span>
              <span className="mt-0.5 block text-xs text-neutral-500">{m.text}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <label className="block max-w-[14rem] space-y-1">
        <span className="text-xs font-medium text-neutral-600">Cantidad de ingresos</span>
        <input
          type="number"
          inputMode="numeric"
          min={1}
          max={capacityMax}
          value={capacity}
          disabled={pending}
          onChange={(e) => setCapacity(e.target.value)}
          className="w-full rounded-md border border-neutral-300 bg-white px-3 py-2 text-sm outline-none hover:border-neutral-400 focus:border-neutral-900 focus:ring-3 focus:ring-neutral-900/10"
        />
        <span className="block text-xs text-neutral-500">De 1 a {capacityMax}. Cada ingreso es un farol en el invernadero del portal.</span>
      </label>

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={save}
          disabled={pending || !dirty}
          className="inline-flex items-center gap-2 rounded-md bg-neutral-900 px-4 py-2 text-sm font-medium text-white transition-opacity disabled:opacity-40"
        >
          {pending && <Loader2 className="size-4 animate-spin" aria-hidden />}
          Guardar cambios
        </button>
        <a href="/portal?vista=1" target="_blank" rel="noreferrer" className="text-sm text-neutral-600 underline underline-offset-2 hover:text-neutral-900">
          Ver vista previa del portal
        </a>
        {msg && !msg.ok && (
          <p role="alert" className="text-sm text-red-600">
            {msg.text}
          </p>
        )}
        <SuccessFlash msg={msg} />
      </div>

      <section className="space-y-2">
        <h3 className="text-sm font-semibold">
          Ingresos gastados <span className="font-normal text-neutral-500">({taken} de {initial.capacity})</span>
        </h3>
        {initial.entries.length === 0 ? (
          <p className="rounded-md border border-dashed border-neutral-300 px-3 py-6 text-center text-sm text-neutral-500">Todavía no ingresó nadie.</p>
        ) : (
          <ul className="divide-y divide-neutral-200 rounded-lg border border-neutral-200 bg-white">
            {initial.entries.map((e) => (
              <li key={e.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                <span className="w-8 shrink-0 text-right font-mono text-xs text-neutral-500">#{e.seq}</span>
                <span className="min-w-0 flex-1 truncate">
                  {e.firstName} {e.lastName}
                </span>
                <time className="hidden shrink-0 text-xs text-neutral-500 sm:block" dateTime={e.claimedAt}>
                  {fmt.format(new Date(e.claimedAt))}
                </time>
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => release(e.id, `${e.firstName} ${e.lastName}`)}
                  className="shrink-0 rounded-md border border-neutral-300 px-2.5 py-1 text-xs hover:bg-neutral-100 disabled:opacity-40"
                >
                  Liberar
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
