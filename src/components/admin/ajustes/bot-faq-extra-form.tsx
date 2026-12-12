"use client";

import { SuccessFlash } from "@/components/admin/ui/success-flash";
import { useState, useTransition } from "react";
import { Loader2, Plus, Trash2 } from "lucide-react";
import { saveBotFaqExtra } from "@/app/admin/ajustes/bot/actions";
import { BOT_FAQ_EXTRA_LIMITS, type BotFaqExtra } from "@/lib/bot/faq-config";
import { InfoTooltip } from "@/components/ui/info-tooltip";

const input =
  "w-full rounded-md border border-neutral-300 bg-white px-3 py-2 text-sm outline-none transition-[border-color,box-shadow] hover:border-neutral-400 focus:border-neutral-900 focus:ring-3 focus:ring-neutral-900/10";

const TIP_CARD =
  "Acá cargás respuestas a preguntas frecuentes que no están en los temas fijos del bot (por ejemplo: envíos, horarios, dirección, medios de pago). El bot usa SOLO estos textos —además de los temas fijos— para contestar en la conversación. Si alguien pregunta algo que no está cargado, el bot no inventa: avisa y deriva a una persona del equipo.";
const TIP_TITULO = "Nombre corto del tema, solo para que vos te ubiques (ej: Envíos). La persona no lo ve.";
const TIP_RESPUESTA =
  "Lo que le dirías a un socio, claro y en 1 a 3 frases (ej: “Sí, enviamos a todo el país por correo. El costo del envío lo definimos al coordinar.”). El bot lo reformula en tono conversacional pero no puede agregar datos que no estén acá. Evitá precios o plazos que cambian seguido y no cargues datos personales de nadie: este texto se envía al servicio de IA (Google) para armar la respuesta. Requiere tener activadas las respuestas conversacionales.";

function Counter({ n, max }: { n: number; max: number }) {
  return <span className={`text-xs tabular-nums ${n > max ? "text-red-600" : "text-neutral-500"}`}>{n}/{max}</span>;
}

export function BotFaqExtraForm({ defaultValues }: { defaultValues: BotFaqExtra[] }) {
  const [rows, setRows] = useState<BotFaqExtra[]>(defaultValues);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  const { max, titulo: maxTitulo, respuesta: maxRespuesta } = BOT_FAQ_EXTRA_LIMITS;

  const edit = (i: number, k: keyof BotFaqExtra, v: string) => setRows((cur) => cur.map((r, j) => (j === i ? { ...r, [k]: v } : r)));

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    start(async () => {
      const res = await saveBotFaqExtra(rows);
      setErrors(res.fieldErrors ?? {});
      setMsg(
        res.ok
          ? { ok: true, text: "Guardado. El bot ya usa estas respuestas." }
          : { ok: false, text: res.error === "error_guardar" ? "No pudimos guardar. Probá de nuevo." : "Revisá los campos marcados." },
      );
    });
  };

  return (
    <form onSubmit={submit} className="space-y-4 rounded-xl border border-neutral-200 bg-white p-4" noValidate>
      <div>
        <h3 className="flex items-center gap-1.5 text-base font-semibold">
          Respuestas propias del bot
          <InfoTooltip text={TIP_CARD} label="Qué son las respuestas propias del bot" />
        </h3>
        <p className="text-sm text-neutral-500">Hasta {max} respuestas. Las filas vacías se ignoran al guardar.</p>
      </div>

      {rows.length === 0 && <p className="text-sm text-neutral-500">Todavía no cargaste ninguna.</p>}
      <ul className="space-y-4">
        {rows.map((r, i) => (
          <li key={i} className="space-y-3 rounded-lg border border-neutral-200 p-3">
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor={`faq-extra-t-${i}`} className="flex items-center gap-1.5 text-xs font-medium text-neutral-600">
                  Título
                  <InfoTooltip text={TIP_TITULO} label="Ayuda sobre el título" />
                </label>
                <Counter n={r.titulo.length} max={maxTitulo} />
              </div>
              <input id={`faq-extra-t-${i}`} className={input} value={r.titulo} onChange={(e) => edit(i, "titulo", e.target.value)} placeholder="Ej: Envíos" />
              {errors[`${i}.titulo`] && <p className="text-xs text-red-600">{errors[`${i}.titulo`]}</p>}
            </div>
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor={`faq-extra-r-${i}`} className="flex items-center gap-1.5 text-xs font-medium text-neutral-600">
                  Respuesta
                  <InfoTooltip text={TIP_RESPUESTA} label="Ayuda sobre la respuesta" />
                </label>
                <Counter n={r.respuesta.length} max={maxRespuesta} />
              </div>
              <textarea id={`faq-extra-r-${i}`} className={input} rows={3} value={r.respuesta} onChange={(e) => edit(i, "respuesta", e.target.value)} />
              {errors[`${i}.respuesta`] && <p className="text-xs text-red-600">{errors[`${i}.respuesta`]}</p>}
            </div>
            <button
              type="button"
              onClick={() => setRows((cur) => cur.filter((_, j) => j !== i))}
              className="inline-flex items-center gap-1 text-xs font-medium text-neutral-500 hover:text-red-600"
            >
              <Trash2 className="size-3.5" aria-hidden />
              Quitar
            </button>
          </li>
        ))}
      </ul>
      {errors.items && <p className="text-xs text-red-600">{errors.items}</p>}

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          disabled={rows.length >= max}
          onClick={() => setRows((cur) => [...cur, { titulo: "", respuesta: "" }])}
          className="inline-flex items-center gap-1.5 rounded-md border border-neutral-300 px-3 py-2 text-sm font-medium hover:bg-neutral-50 disabled:opacity-50"
        >
          <Plus className="size-4" aria-hidden />
          Agregar respuesta
        </button>
        <button
          type="submit"
          disabled={pending}
          className="inline-flex items-center gap-2 rounded-md bg-neutral-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-60"
        >
          {pending && <Loader2 className="size-4 animate-spin" aria-hidden />}
          Guardar
        </button>
        {msg && !msg.ok && (
          <p role="alert" className="text-sm text-red-600">
            {msg.text}
          </p>
        )}
        <SuccessFlash msg={msg} />
      </div>
    </form>
  );
}
