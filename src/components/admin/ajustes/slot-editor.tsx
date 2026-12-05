"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2, RotateCcw, X } from "lucide-react";
import { FileUploadCard } from "@/components/ui/file-upload-card";
import { useUploadItems } from "@/components/ui/use-upload-items";
import { FocalImage } from "@/components/publico/landing/focal-image";
import {
  clampFocal,
  focalDelta,
  LIMITS,
  SLOT_META,
  type SlotConfig,
  type SlotId,
} from "@/lib/landing/media";

export type LibraryItem = { src: string; label: string };

type Props = {
  slot: SlotId;
  value: SlotConfig;
  defaultValue: SlotConfig;
  library: LibraryItem[];
  onSave: (cfg: SlotConfig) => Promise<{ ok: boolean; error?: string }>;
  onReset: () => Promise<{ ok: boolean; error?: string }>;
  onUpload: (fd: FormData) => Promise<{ ok: boolean; url?: string; error?: string }>;
  onClose: () => void;
};

const MAX_SIDE = 2400;
const MAX_BYTES = 900_000;
const ERRORS: Record<string, string> = {
  imagen_muy_grande: "La foto pesa demasiado, probá con una más chica.",
  imagen_invalida: "El archivo no es una imagen válida.",
  cupo_almacenamiento: "Llegaste al cupo de almacenamiento de tu plan. Pedí una ampliación a MiONG.",
  error_imagen: "No pudimos subir la foto. Probá de nuevo.",
  error_guardar: "No pudimos guardar. Probá de nuevo.",
  imagen_no_permitida: "Esa foto no está permitida.",
};

/** Redimensiona en el navegador (lado mayor 2400 px) y exporta WebP liviano. */
async function toWebp(file: File): Promise<Blob> {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas");
  c.width = Math.round(bmp.width * k);
  c.height = Math.round(bmp.height * k);
  c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
  for (const q of [0.82, 0.7, 0.58, 0.45]) {
    const blob = await new Promise<Blob | null>((res) => c.toBlob(res, "image/webp", q));
    if (blob && blob.size <= MAX_BYTES) return blob;
  }
  throw new Error("muy_grande");
}

function Frame({
  aspect,
  cfg,
  sample,
  slot,
  label,
  widthClass,
  onDrag,
  onKey,
  onNatural,
}: {
  aspect: number;
  cfg: SlotConfig;
  sample: string;
  slot: SlotId;
  label: string;
  widthClass: string;
  onDrag: (dx: number, dy: number, frame: { w: number; h: number }) => void;
  onKey: (dx: number, dy: number) => void;
  onNatural: (n: { w: number; h: number }) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const last = useRef<{ x: number; y: number } | null>(null);
  const isHero = slot === "hero" || slot === "outro";
  return (
    <figure className={`${widthClass} shrink-0`}>
      <div
        ref={ref}
        tabIndex={0}
        role="img"
        aria-label={`${label}: arrastrá para encuadrar la foto (o usá las flechas)`}
        onPointerDown={(e) => {
          last.current = { x: e.clientX, y: e.clientY };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (!last.current || !ref.current) return;
          const dx = e.clientX - last.current.x;
          const dy = e.clientY - last.current.y;
          last.current = { x: e.clientX, y: e.clientY };
          const r = ref.current.getBoundingClientRect();
          onDrag(dx, dy, { w: r.width, h: r.height });
        }}
        onPointerUp={() => (last.current = null)}
        onKeyDown={(e) => {
          const step = e.shiftKey ? 5 : 2;
          const m: Record<string, [number, number]> = {
            ArrowLeft: [-step, 0],
            ArrowRight: [step, 0],
            ArrowUp: [0, -step],
            ArrowDown: [0, step],
          };
          if (m[e.key]) {
            e.preventDefault();
            onKey(...m[e.key]);
          }
        }}
        style={{ aspectRatio: String(aspect), containerType: "inline-size" }}
        className="relative cursor-grab touch-none overflow-hidden rounded-lg bg-pub-night outline-none ring-neutral-900/20 focus-visible:ring-2 active:cursor-grabbing"
      >
        <FocalImage src={cfg.src} cfg={cfg} onLoad={(e) => onNatural({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })} />
        <div className="absolute inset-0 bg-pub-night" style={{ opacity: cfg.overlay }} />
        <div className="absolute inset-0 bg-gradient-to-b from-pub-night/40 via-transparent to-pub-night/70" />
        <div className="pointer-events-none absolute inset-x-0 bottom-0 p-3 text-center text-pub-on-night">
          <p className="font-extrabold uppercase leading-none tracking-tight" style={{ fontSize: isHero ? "min(11cqw, 44px)" : "min(7cqw, 20px)" }}>
            {sample}
          </p>
          <p className="mt-1 text-[10px] leading-snug text-pub-on-night-dim">Así se lee el texto sobre la foto.</p>
        </div>
      </div>
      <figcaption className="mt-1.5 text-center text-[11px] text-neutral-500">{label}</figcaption>
    </figure>
  );
}

function Slider({
  label,
  value,
  min,
  max,
  step,
  display,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  display: string;
  onChange: (v: number) => void;
}) {
  return (
    <label className="block space-y-1">
      <span className="flex justify-between text-xs font-medium text-neutral-600">
        {label}
        <span className="tabular-nums text-neutral-500">{display}</span>
      </span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} className="w-full accent-neutral-900" />
    </label>
  );
}

export function SlotEditor({ slot, value, defaultValue, library, onSave, onReset, onUpload, onClose }: Props) {
  const meta = SLOT_META[slot];
  const [cfg, setCfg] = useState<SlotConfig>(value);
  const [lib, setLib] = useState<LibraryItem[]>(library);
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null);
  const [busy, setBusy] = useState<"save" | "reset" | "upload" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const up = useUploadItems();
  const dirty = JSON.stringify(cfg) !== JSON.stringify(value);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose]);

  const set = useCallback((p: Partial<SlotConfig>) => setCfg((c) => ({ ...c, ...p })), []);

  const drag = useCallback(
    (dx: number, dy: number, frame: { w: number; h: number }) => {
      if (!natural) return;
      setCfg((c) => ({
        ...c,
        fx: clampFocal(c.fx + focalDelta(dx, frame, natural, c.zoom, "x")),
        fy: clampFocal(c.fy + focalDelta(dy, frame, natural, c.zoom, "y")),
      }));
    },
    [natural],
  );
  // Teclado: mueve el foco en puntos porcentuales directamente.
  const nudge = useCallback((dx: number, dy: number) => setCfg((c) => ({ ...c, fx: clampFocal(c.fx + dx), fy: clampFocal(c.fy + dy) })), []);

  async function pick(file: File | undefined) {
    setError(null);
    if (!file) return;
    up.clear();
    if (!file.type.startsWith("image/")) {
      up.add(file, { status: "error", errorMessage: ERRORS.imagen_invalida });
      return;
    }
    setBusy("upload");
    const id = up.add(file, { progress: 15, message: "Preparando la foto…" });
    try {
      const blob = await toWebp(file);
      up.patch(id, { progress: 55, message: "Guardando…" });
      const fd = new FormData();
      fd.set("image", blob, "foto.webp");
      const res = await onUpload(fd);
      if (!res.ok || !res.url) return up.patch(id, { status: "error", errorMessage: ERRORS[res.error ?? ""] ?? ERRORS.error_imagen });
      up.patch(id, { status: "completed", progress: 100, message: undefined });
      setTimeout(() => up.remove(id), 2000);
      setLib((l) => [{ src: res.url!, label: "Subida por el equipo" }, ...l]);
      setCfg((c) => ({ ...c, src: res.url!, fx: 50, fy: 50, zoom: 1 }));
    } catch (e) {
      up.patch(id, { status: "error", errorMessage: e instanceof Error && e.message === "muy_grande" ? ERRORS.imagen_muy_grande : "No pudimos leer esa imagen." });
    } finally {
      setBusy(null);
    }
  }

  async function save() {
    setBusy("save");
    setError(null);
    const res = await onSave(cfg);
    setBusy(null);
    if (!res.ok) return setError(ERRORS[res.error ?? ""] ?? ERRORS.error_guardar);
    onClose();
  }

  async function reset() {
    setBusy("reset");
    setError(null);
    const res = await onReset();
    setBusy(null);
    if (!res.ok) return setError(ERRORS[res.error ?? ""] ?? ERRORS.error_guardar);
    onClose();
  }

  return (
    <div role="dialog" aria-modal="true" aria-label={`Editar ${meta.label}`} className="fixed inset-0 z-50 flex items-stretch justify-center bg-black/50 p-0 sm:p-6">
      <div className="flex w-full max-w-5xl flex-col overflow-hidden bg-white shadow-2xl sm:rounded-xl">
        <header className="flex items-start justify-between gap-4 border-b border-neutral-200 px-5 py-4">
          <div>
            <h2 className="text-base font-semibold">{meta.label}</h2>
            <p className="text-sm text-neutral-500">{meta.hint}</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Cerrar" className="rounded-md p-1.5 text-neutral-500 hover:bg-neutral-100">
            <X className="size-5" />
          </button>
        </header>

        <div className="grid flex-1 gap-6 overflow-y-auto p-5 lg:grid-cols-[1fr_300px]">
          {/* Vista previa en tiempo real */}
          <section aria-label="Vista previa" className="space-y-3">
            <div className="flex flex-wrap items-start gap-5 rounded-lg bg-neutral-100 p-4">
              <Frame aspect={meta.desktopAspect} cfg={cfg} sample={meta.sample} slot={slot} label="Escritorio" widthClass="w-full max-w-[460px] flex-1" onDrag={drag} onKey={nudge} onNatural={setNatural} />
              <Frame aspect={meta.mobileAspect} cfg={cfg} sample={meta.sample} slot={slot} label="Celular" widthClass="w-[150px]" onDrag={drag} onKey={nudge} onNatural={setNatural} />
            </div>
            <p className="text-xs text-neutral-500">Arrastrá la foto para elegir qué parte se ve (también con las flechas del teclado). Los dos recuadros comparten el mismo encuadre.</p>

            {/* Biblioteca */}
            <div className="space-y-2">
              <h3 className="text-sm font-medium">Foto</h3>
              <FileUploadCard
                compact
                ariaLabel="Subir foto nueva"
                dropLabel="Elegí una foto nueva o arrastrala acá."
                hint="Cualquier imagen: la achicamos solas antes de guardarla."
                accept="image/*"
                disabled={busy !== null}
                files={up.items}
                onFilesChange={(fs) => pick(fs[0])}
                onFileRemove={up.remove}
              />
              <ul className="grid grid-cols-3 gap-2 sm:grid-cols-5">
                {lib.map((it) => (
                  <li key={it.src}>
                    <button
                      type="button"
                      onClick={() => setCfg((c) => ({ ...c, src: it.src, fx: 50, fy: 50, zoom: 1 }))}
                      title={it.label}
                      aria-pressed={cfg.src === it.src}
                      className={`relative block aspect-[4/3] w-full overflow-hidden rounded-md bg-neutral-200 ring-offset-1 ${cfg.src === it.src ? "ring-2 ring-neutral-900" : "hover:ring-2 hover:ring-neutral-300"}`}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={it.src} alt={it.label} loading="lazy" className="size-full object-cover" />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          </section>

          {/* Controles */}
          <aside className="space-y-5">
            <Slider label="Oscurecer (overlay)" value={cfg.overlay} min={LIMITS.overlay.min} max={LIMITS.overlay.max} step={0.01} display={`${Math.round(cfg.overlay * 100)}%`} onChange={(v) => set({ overlay: v })} />
            <Slider label="Desenfoque" value={cfg.blur} min={LIMITS.blur.min} max={LIMITS.blur.max} step={0.5} display={`${cfg.blur}px`} onChange={(v) => set({ blur: v })} />
            <Slider label="Zoom" value={cfg.zoom} min={LIMITS.zoom.min} max={LIMITS.zoom.max} step={0.05} display={`${cfg.zoom.toFixed(2)}×`} onChange={(v) => set({ zoom: v })} />
            <p className="rounded-md bg-neutral-50 p-3 text-xs leading-relaxed text-neutral-600">
              Recomendado: overlay de 50% a 75% para que el texto siempre se lea. La foto funciona como textura de fondo.
            </p>
            {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
          </aside>
        </div>

        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-neutral-200 bg-neutral-50 px-5 py-3">
          <button type="button" onClick={reset} disabled={busy !== null} className="flex items-center gap-1.5 rounded-md px-3 py-2 text-sm text-neutral-600 hover:bg-neutral-200 disabled:opacity-50">
            {busy === "reset" ? <Loader2 className="size-4 animate-spin" /> : <RotateCcw className="size-4" />}
            Restaurar original
          </button>
          <div className="flex gap-2">
            <button type="button" onClick={onClose} className="rounded-md border border-neutral-300 px-4 py-2 text-sm hover:bg-neutral-100">
              Cancelar
            </button>
            <button type="button" onClick={save} disabled={busy !== null || !dirty} className="flex items-center gap-1.5 rounded-md bg-neutral-900 px-4 py-2 text-sm font-medium text-white hover:bg-neutral-800 disabled:opacity-40">
              {busy === "save" && <Loader2 className="size-4 animate-spin" />}
              Guardar cambios
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}
