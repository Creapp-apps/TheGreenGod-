"use client";

import { forwardRef, useCallback, useEffect, useId, useRef, useState, type DragEvent, type KeyboardEvent, type ReactNode } from "react";
import { AnimatePresence, motion, useReducedMotion, type Variants } from "motion/react";
import { AlertCircle, CheckCircle2, File as FileIcon, Trash2, UploadCloud, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { Progress } from "@/components/ui/progress";

// Adaptación del FileUploadCard de 21st.dev al panel: textos en es-AR sobrescribibles, un solo archivo
// por defecto, variante compacta y progreso real (lo informa quien lo usa, según su flujo).

export type UploadStatus = "uploading" | "completed" | "error";
export interface UploadedFile {
  id: string;
  file: File;
  /** 0 a 100. */
  progress: number;
  status: UploadStatus;
  /** Motivo, solo con status "error". */
  errorMessage?: string;
  /** Texto de estado propio mientras sube (p. ej. "Comprimiendo peso…"). */
  message?: string;
}

export interface FileUploadCardLabels {
  uploading: string;
  completed: string;
  error: string;
  remove: (name: string) => string;
}

const DEFAULT_LABELS: FileUploadCardLabels = {
  uploading: "Subiendo…",
  completed: "Listo",
  error: "Error",
  remove: (name) => `Quitar ${name}`,
};

const UPLOAD_PHRASES = ["Subiendo…", "Verificando el archivo…", "Guardando de forma segura…", "Casi listo…"];

/** Avance suave: sigue al real, sigue avanzando despacio mientras el servidor trabaja (hasta 92 %) y, al completarse, llena la barra sin saltos. */
function useSmoothProgress(status: UploadStatus, target: number): number {
  const [shown, setShown] = useState(() => (status === "completed" ? 100 : target));
  useEffect(() => {
    if (status === "error") return;
    const id = setInterval(() => {
      setShown((v) => {
        if (status === "completed") return v >= 100 ? 100 : Math.min(100, v + Math.max((100 - v) * 0.14, 0.8));
        const creep = (92 - v) * 0.012;
        const chase = target > v ? (target - v) * 0.14 : 0;
        return Math.min(92, v + Math.max(creep, chase));
      });
    }, 100);
    return () => clearInterval(id);
  }, [status, target]);
  return shown;
}

function UploadRow({ f, dk, reduce, variants, labels: L, onRemove }: { f: UploadedFile; dk: boolean; reduce: boolean; variants: Variants; labels: FileUploadCardLabels; onRemove: () => void }) {
  const shown = useSmoothProgress(f.status, f.progress);
  // La barra queda un instante al 100 % antes de plegarse: el cierre no es un corte.
  const [barGone, setBarGone] = useState(f.status === "completed");
  const full = f.status === "completed" && shown >= 100;
  useEffect(() => {
    if (!full) return;
    const t = setTimeout(() => setBarGone(true), reduce ? 0 : 450);
    return () => clearTimeout(t);
  }, [full, reduce]);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (f.status !== "uploading") return;
    const id = setInterval(() => setTick((n) => n + 1), 2200);
    return () => clearInterval(id);
  }, [f.status]);
  const phase: "uploading" | "finishing" | "completed" | "error" = f.status === "error" ? "error" : f.status === "uploading" ? "uploading" : barGone || reduce ? "completed" : "finishing";
  const showBar = f.status === "uploading" || (f.status === "completed" && !barGone && !reduce);
  const text = f.message ?? UPLOAD_PHRASES[tick % UPLOAD_PHRASES.length] ?? L.uploading;
  return (
            <motion.li
              layout={!reduce}
              variants={variants}
              initial="hidden"
              animate="visible"
              exit="hidden"
              transition={{ duration: reduce ? 0 : 0.2, ease: "easeOut" }}
              data-status={f.status}
              className={cn("min-w-0 rounded-lg border p-2.5", dk ? "border-pub-line-dark bg-pub-night" : "border-neutral-200 bg-white")}
            >
              <div className="flex items-center gap-3">
                <span className={cn("flex size-9 shrink-0 flex-col items-center justify-center rounded-md text-[10px] font-bold leading-none", dk ? "bg-pub-lime/15 text-pub-lime" : "bg-neutral-100 text-neutral-600")} aria-hidden>
                  <FileIcon className="mb-0.5 size-3 opacity-60" />
                  {typeBadge(f.file)}
                </span>
                <div className="min-w-0 flex-1">
                  <p className={cn("truncate text-sm font-medium", dk ? "text-pub-on-night" : "text-neutral-900")}>{f.file.name}</p>
                  <p className={cn("flex items-center gap-1 text-xs", f.status === "error" ? (dk ? "text-red-300" : "text-red-700") : f.status === "completed" ? (dk ? "text-pub-lime" : "text-emerald-700") : dk ? "text-pub-on-night-dim" : "text-neutral-500")}>
                    {phase === "completed" && (
                      <motion.span initial={reduce ? false : { scale: 0.3, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: "spring", stiffness: 380, damping: 18 }} className="inline-flex">
                        <CheckCircle2 className="size-3.5 shrink-0" aria-hidden />
                      </motion.span>
                    )}
                    {f.status === "error" && <AlertCircle className="size-3.5 shrink-0" aria-hidden />}
                    <AnimatePresence mode="wait" initial={false}>
                      <motion.span
                        key={phase + (phase === "uploading" ? text : "")}
                        initial={reduce ? false : { opacity: 0, y: 4 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={reduce ? { opacity: 0 } : { opacity: 0, y: -4 }}
                        transition={{ duration: 0.2 }}
                        className="truncate"
                      >
                        {phase === "uploading"
                          ? `${text} · ${formatFileSize((f.file.size * shown) / 100)} de ${formatFileSize(f.file.size)}`
                          : phase === "finishing"
                            ? `Finalizando · ${formatFileSize(f.file.size)}`
                            : phase === "completed"
                              ? `${L.completed} · ${formatFileSize(f.file.size)}`
                              : (f.errorMessage ?? L.error)}
                      </motion.span>
                    </AnimatePresence>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onRemove}
                  aria-label={L.remove(f.file.name)}
                  className={cn("rounded-md p-1.5 focus-visible:outline-2 focus-visible:outline-offset-1", dk ? "text-pub-on-night-dim hover:bg-red-500/15 hover:text-red-300 focus-visible:outline-pub-lime" : "text-neutral-500 hover:bg-red-50 hover:text-red-600 focus-visible:outline-emerald-600")}
                >
                  {f.status === "uploading" ? <X className="size-4" aria-hidden /> : <Trash2 className="size-4" aria-hidden />}
                </button>
              </div>
              <AnimatePresence initial={false}>
                {showBar && (
                  <motion.div key="bar" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }} transition={{ duration: reduce ? 0 : 0.35, ease: "easeOut" }} className="overflow-hidden">
                    <Progress value={shown} label={f.file.name} className="mt-2" smooth tone={dk ? "dark" : "light"} />
                  </motion.div>
                )}
              </AnimatePresence>
            </motion.li>
  );
}

export interface FileUploadCardProps {
  files: UploadedFile[];
  /** Archivos elegidos (por el selector o arrastrados), ya recortados a `maxFiles`. */
  onFilesChange: (files: File[]) => void;
  onFileRemove: (id: string) => void;
  onClose?: () => void;
  title?: string;
  description?: string;
  icon?: ReactNode;
  dropLabel?: string;
  hint?: ReactNode;
  browseLabel?: string;
  labels?: Partial<FileUploadCardLabels>;
  /** Mismo formato que el atributo `accept` del input. */
  accept?: string;
  multiple?: boolean;
  /** Tope de archivos por selección (1 si no es `multiple`). */
  maxFiles?: number;
  disabled?: boolean;
  compact?: boolean;
  /** "dark": para paneles sobre fondo oscuro (sitio público). */
  tone?: "light" | "dark";
  id?: string;
  /** Nombre accesible de la zona de carga. */
  ariaLabel?: string;
  className?: string;
}

const cardVariants = { hidden: { opacity: 0, y: 20 }, visible: { opacity: 1, y: 0 } };
const fileItemVariants = { hidden: { opacity: 0, x: -20 }, visible: { opacity: 1, x: 0 } };
const still = { hidden: { opacity: 1 }, visible: { opacity: 1 } };

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const u = ["B", "KB", "MB", "GB"];
  const i = Math.min(u.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const n = bytes / 1024 ** i;
  return `${(i === 0 ? String(Math.round(n)) : n.toFixed(n >= 10 ? 0 : 1)).replace(".", ",")} ${u[i]}`;
}

/** ¿El archivo cumple con un atributo `accept` (tipos MIME, comodines `image/*` y extensiones)? */
export function matchesAccept(file: { name: string; type: string }, accept?: string): boolean {
  if (!accept) return true;
  const type = file.type.toLowerCase();
  const name = file.name.toLowerCase();
  return accept
    .split(",")
    .map((t) => t.trim().toLowerCase())
    .filter(Boolean)
    .some((t) => (t.startsWith(".") ? name.endsWith(t) : t.endsWith("/*") ? type.startsWith(t.slice(0, -1)) : type === t));
}

function typeBadge(file: File): string {
  const ext = file.name.includes(".") ? file.name.split(".").pop()! : "";
  return (ext || file.type.split("/")[1] || "ARCH").slice(0, 4).toUpperCase();
}

export const FileUploadCard = forwardRef<HTMLDivElement, FileUploadCardProps>(function FileUploadCard(
  {
    files,
    onFilesChange,
    onFileRemove,
    onClose,
    title,
    description,
    icon,
    dropLabel = "Elegí un archivo o arrastralo acá.",
    hint,
    browseLabel = "Examinar archivo",
    labels,
    accept,
    multiple = false,
    maxFiles,
    disabled = false,
    compact = false,
    tone = "light",
    id,
    ariaLabel,
    className,
  },
  ref,
) {
  const uid = useId();
  const inputId = id ?? `${uid}-file`;
  const inputRef = useRef<HTMLInputElement>(null);
  const reduce = useReducedMotion();
  const [isDragging, setDragging] = useState(false);
  const L = { ...DEFAULT_LABELS, ...labels };
  const limit = multiple ? (maxFiles ?? Infinity) : 1;
  const dk = tone === "dark";
  const hasHeader = Boolean(title || description || onClose);
  // Lo que el lector de pantalla anuncia: el estado del archivo más reciente.
  const live = files.length ? files[files.length - 1] : null;
  const liveText = live ? (live.status === "error" ? (live.errorMessage ?? L.error) : live.status === "completed" ? L.completed : (live.message ?? L.uploading)) : "";

  const emit = useCallback(
    (list: FileList | File[] | null | undefined) => {
      if (disabled || !list) return;
      const arr = Array.from(list).slice(0, limit);
      if (arr.length) onFilesChange(arr);
    },
    [disabled, limit, onFilesChange],
  );

  const stop = (e: DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
  };
  const onDragEnter = (e: DragEvent) => {
    stop(e);
    if (!disabled) setDragging(true);
  };
  const onDragOver = (e: DragEvent) => {
    stop(e);
    if (!disabled) setDragging(true);
  };
  const onDragLeave = (e: DragEvent) => {
    stop(e);
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
  };
  const onDrop = (e: DragEvent) => {
    stop(e);
    setDragging(false);
    emit(e.dataTransfer?.files);
  };
  const browse = () => {
    if (!disabled) inputRef.current?.click();
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      browse();
    }
  };

  const card = reduce ? still : cardVariants;
  const item = reduce ? still : fileItemVariants;

  return (
    <motion.div
      ref={ref}
      variants={card}
      initial="hidden"
      animate="visible"
      transition={{ duration: reduce ? 0 : 0.3, ease: "easeOut" }}
      data-compact={compact || undefined}
      className={cn("w-full min-w-0 rounded-xl border", dk ? "border-pub-line-dark bg-pub-night-2" : "border-neutral-200 bg-white", compact ? "p-2.5" : "p-4 shadow-sm", className)}
    >
      {hasHeader && (
        <div className="mb-3 flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-start gap-3">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-neutral-200 bg-neutral-50 text-neutral-600" aria-hidden>
              {icon ?? <UploadCloud className="size-4" />}
            </span>
            <div className="min-w-0">
              {title && <h3 className="text-sm font-semibold text-neutral-900">{title}</h3>}
              {description && <p className="text-xs text-neutral-500">{description}</p>}
            </div>
          </div>
          {onClose && (
            <button type="button" onClick={onClose} aria-label="Cerrar" className="rounded-md p-1.5 text-neutral-500 hover:bg-neutral-100 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-emerald-600">
              <X className="size-4" aria-hidden />
            </button>
          )}
        </div>
      )}

      <div
        role="button"
        tabIndex={disabled ? -1 : 0}
        aria-disabled={disabled || undefined}
        aria-label={ariaLabel ?? [title, dropLabel].filter(Boolean).join(". ")}
        data-dragging={isDragging || undefined}
        onClick={browse}
        onKeyDown={onKey}
        onDragEnter={onDragEnter}
        onDragOver={onDragOver}
        onDragLeave={onDragLeave}
        onDrop={onDrop}
        className={cn(
          "flex flex-col items-center justify-center rounded-lg border-2 border-dashed text-center transition-colors duration-200 motion-reduce:transition-none",
          "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600",
          compact ? "gap-1.5 px-3 py-3" : "gap-2 px-4 py-6",
          isDragging ? (dk ? "border-pub-lime bg-pub-lime/10" : "border-emerald-500 bg-emerald-50") : dk ? "border-pub-on-night/30 bg-pub-night hover:border-pub-lime/70" : "border-neutral-300 bg-neutral-50 hover:border-neutral-400",
          disabled ? "cursor-not-allowed opacity-60" : "cursor-pointer",
        )}
      >
        <UploadCloud className={cn(compact ? "size-5" : "size-7", isDragging ? (dk ? "text-pub-lime" : "text-emerald-600") : dk ? "text-pub-lime/80" : "text-neutral-400")} aria-hidden />
        <p className={cn("text-sm", dk ? "text-pub-on-night" : "text-neutral-700")}>{dropLabel}</p>
        <span className={cn("inline-flex h-8 items-center rounded-md border px-3 text-xs font-bold", dk ? "border-pub-lime bg-pub-lime text-pub-night" : "border-neutral-300 bg-white font-medium text-neutral-800")}>{browseLabel}</span>
        {hint && <p className={cn("text-xs", dk ? "text-pub-on-night-dim" : "text-neutral-500")}>{hint}</p>}
        <input
          ref={inputRef}
          id={inputId}
          type="file"
          accept={accept}
          multiple={multiple && limit > 1}
          disabled={disabled}
          tabIndex={-1}
          aria-hidden="true"
          className="sr-only"
          onClick={(e) => e.stopPropagation()}
          onChange={(e) => {
            emit(e.target.files);
            e.target.value = "";
          }}
        />
      </div>

      <p role="status" aria-live="polite" className="sr-only">
        {liveText}
      </p>

      <ul className={cn("min-w-0 space-y-2", files.length > 0 && "mt-3")}>
        <AnimatePresence initial={false}>
          {files.map((f) => (
            <UploadRow key={f.id} f={f} dk={dk} reduce={!!reduce} variants={item} labels={L} onRemove={() => onFileRemove(f.id)} />
          ))}
        </AnimatePresence>
      </ul>
    </motion.div>
  );
});
