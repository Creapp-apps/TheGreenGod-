import { CompressError, COMPRESS_ERROR_MESSAGES, type LogoKind } from "@/lib/brand/compress-image";

/** Fases visibles en el modal de progreso al subir un logo. */
export type UploadPhase = "preparing" | "uploading" | "done" | "error";
export const MIN_MODAL_MS = 600;

export const PROGRESS_MESSAGES = {
  preparing: ["Fabricando tu logo…", "Comprimiendo peso…", "Ajustando tamaño…"],
  uploading: ["Guardando…"],
  done: ["¡Listo!"],
} as const;

type UploadResult = { ok: true; url: string } | { ok: false; message: string };

export type UploadFlowDeps = {
  compress: (file: File, kind: LogoKind) => Promise<File>;
  upload: (kind: LogoKind, file: File) => Promise<UploadResult>;
  onPhase: (phase: UploadPhase, message?: string) => void;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
};

/** Comprime y sube. Informa cada fase y garantiza que el modal dure al menos MIN_MODAL_MS (sin parpadeo). */
export async function runLogoUpload(kind: LogoKind, file: File, deps: UploadFlowDeps): Promise<UploadResult> {
  const now = deps.now ?? Date.now;
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const start = now();
  const settle = async () => {
    const left = MIN_MODAL_MS - (now() - start);
    if (left > 0) await sleep(left);
  };
  deps.onPhase("preparing");
  let res: UploadResult;
  try {
    const ready = await deps.compress(file, kind);
    deps.onPhase("uploading");
    res = await deps.upload(kind, ready);
  } catch (e) {
    const message = e instanceof CompressError ? COMPRESS_ERROR_MESSAGES[e.code] : "No pudimos subir el logo. Probá de nuevo.";
    await settle();
    deps.onPhase("error", message);
    return { ok: false, message };
  }
  await settle();
  if (res.ok) deps.onPhase("done");
  else deps.onPhase("error", res.message);
  return res;
}

/** Porcentaje que muestra la barra en cada fase (la compresión avanza de a pasos hasta `PREPARING_CAP`). */
export const PHASE_PROGRESS = { preparing: 10, uploading: 75, done: 100, error: 0 } as const satisfies Record<UploadPhase, number>;
export const PREPARING_CAP = 60;

/** Paso `tick` de la fase de preparación: mensaje que rota y avance que crece sin pasar del tope. */
export function preparingStep(tick: number): { message: string; progress: number } {
  const msgs = PROGRESS_MESSAGES.preparing;
  return { message: msgs[tick % msgs.length], progress: Math.min(PREPARING_CAP, PHASE_PROGRESS.preparing + tick * 12) };
}
