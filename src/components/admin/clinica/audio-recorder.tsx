"use client";

import { useRef, useState } from "react";
import { Loader2, Mic, Square } from "lucide-react";
import type { AiSummary } from "@/lib/clinica/audio-ai";
import { ghostBtn } from "./messages";

/** Graba la consulta, la manda al servidor (transcribe y resume) y devuelve el resumen. El audio no se guarda. */
export function AudioRecorder({ onResult }: { onResult: (s: AiSummary) => void }) {
  const [state, setState] = useState<"idle" | "recording" | "processing">("idle");
  const [error, setError] = useState<string | null>(null);
  const rec = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);

  async function start() {
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mr = new MediaRecorder(stream);
      chunks.current = [];
      mr.ondataavailable = (e) => e.data.size && chunks.current.push(e.data);
      mr.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        setState("processing");
        const blob = new Blob(chunks.current, { type: mr.mimeType || "audio/webm" });
        const form = new FormData();
        form.set("audio", blob, "consulta.webm");
        try {
          const res = await fetch("/admin/clinica/audio", { method: "POST", body: form });
          const json = (await res.json().catch(() => ({}))) as { summary?: AiSummary; error?: string };
          if (res.ok && json.summary) onResult(json.summary);
          else setError(json.error ?? "No pudimos procesar el audio. Probá de nuevo.");
        } catch {
          setError("No pudimos procesar el audio. Probá de nuevo.");
        }
        setState("idle");
      };
      rec.current = mr;
      mr.start();
      setState("recording");
    } catch {
      setError("No pudimos acceder al micrófono. Revisá los permisos del navegador.");
    }
  }

  return (
    <div className="space-y-1.5">
      {state === "recording" ? (
        <button type="button" onClick={() => rec.current?.stop()} className={`${ghostBtn} border-red-200 text-red-700 hover:bg-red-50`}>
          <Square className="size-4 animate-pulse fill-current" aria-hidden="true" /> Detener y resumir
        </button>
      ) : (
        <button type="button" onClick={start} disabled={state === "processing"} className={ghostBtn}>
          {state === "processing" ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Mic className="size-4" aria-hidden="true" />}
          {state === "processing" ? "Procesando consulta…" : "Grabar consulta con IA"}
        </button>
      )}
      {error && (
        <p role="alert" className="text-xs text-red-600">
          {error}
        </p>
      )}
      <p className="text-xs text-neutral-500">El audio se transcribe con un servicio externo y no se guarda: solo queda el resumen que revises.</p>
    </div>
  );
}
