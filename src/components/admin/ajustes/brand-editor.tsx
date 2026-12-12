"use client";

import { SuccessFlash } from "@/components/admin/ui/success-flash";
import { useEffect, useId, useMemo, useRef, useState, useTransition, type CSSProperties } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { TOTAL_BRAND_ASSETS, countMissingBrandAssets } from "@/lib/brand/missing-assets";
import { removeBrandLogo, saveBranding, uploadBrandLogo } from "@/app/admin/ajustes/marca/actions";
import { BRAND_NAME_MAX, BRAND_TAGLINE_MAX } from "@/lib/brand/limits";
import { BrandGlyph } from "@/components/brand/fallback-mark";
import { brandCssVars } from "@/lib/brand/css";
import { compressLogo } from "@/lib/brand/compress-image";
import { PHASE_PROGRESS, preparingStep, runLogoUpload } from "@/lib/brand/upload-flow";
import { ColorInput, DEFAULT_SWATCHES } from "@/components/ui/color-input";
import { FileUploadCard, type UploadedFile } from "@/components/ui/file-upload-card";
import { nextUploadId } from "@/components/ui/use-upload-items";
import { derivePalette, fixPalette, isHex, validatePalette, type BrandPalette, type PaletteIssue, type PaletteKey } from "@/lib/brand/palette";

// Solo lógica pura en el cliente (contraste, corrección, derivación): la vista previa no llama al servidor.
// El servidor revalida todo al guardar (saveBranding) y valida cada logo (uploadBrandLogo).

type LogoKind = "mark" | "wordmark" | "favicon" | "og";
export type BrandEditorInitial = {
  displayName: string;
  tagline: string | null;
  palette: BrandPalette;
  logos: Record<LogoKind, string | null>;
};

const COLORS: { key: PaletteKey; label: string }[] = [
  { key: "primary", label: "Color principal" },
  { key: "primaryDark", label: "Principal oscuro" },
  { key: "tint", label: "Tono suave" },
  { key: "accent", label: "Acento" },
  { key: "night", label: "Fondo oscuro" },
  { key: "onNight", label: "Texto sobre fondo oscuro" },
  { key: "onNightDim", label: "Texto secundario sobre fondo oscuro" },
  { key: "line", label: "Líneas y bordes" },
  { key: "mist", label: "Fondo claro" },
  { key: "ink", label: "Texto principal" },
  { key: "muted", label: "Texto secundario" },
];

const PAIR_LABEL: Record<PaletteIssue["pair"], string> = {
  "onNight/night": "El texto sobre el fondo oscuro",
  "white/primary": "El texto blanco sobre el color principal",
  "accent/night": "El acento sobre el fondo oscuro",
};

const LOGOS: { kind: LogoKind; label: string; hint: string }[] = [
  { kind: "mark", label: "Isotipo", hint: "El ícono cuadrado de la ONG. Se usa en el menú y en el ingreso." },
  { kind: "wordmark", label: "Logo con nombre", hint: "El logo horizontal, con el nombre. Se usa en el encabezado y los documentos." },
  { kind: "favicon", label: "Ícono de pestaña", hint: "Cuadrado y simple: se ve muy chico en la pestaña del navegador." },
  { kind: "og", label: "Imagen para compartir", hint: "Se ve cuando alguien comparte el sitio por WhatsApp o redes. Mejor apaisada." },
];

const SAVE_ERRORS = {
  invalido: `Revisá los datos: el nombre es obligatorio (hasta ${BRAND_NAME_MAX} caracteres), el lema tiene hasta ${BRAND_TAGLINE_MAX} y cada color tiene que ser válido.`,
  guardar: "No pudimos guardar. Probá de nuevo.",
} as const;

const input =
  "w-full rounded-md border border-neutral-300 bg-white px-3 py-2 text-sm outline-none transition-[border-color,box-shadow] hover:border-neutral-400 focus:border-neutral-900 focus:ring-3 focus:ring-neutral-900/10";
const btn =
  "rounded-md border border-neutral-300 bg-white px-3 py-1.5 text-sm font-medium text-neutral-800 hover:bg-neutral-50 disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-emerald-600";

/** Razón de contraste con 2 decimales. Si no llega al mínimo se redondea hacia abajo, para que nunca parezca cumplirlo. */
export const ratioText = (n: number, belowMin = false) => ((belowMin ? Math.floor(n * 100) / 100 : Math.round(n * 100) / 100).toFixed(2)).replace(".", ",");

export function BrandEditor({ initial, maxLogoBytes }: { initial: BrandEditorInitial; maxLogoBytes: number }) {
  const router = useRouter();
  const uid = useId();
  const [name, setName] = useState(initial.displayName);
  const [tagline, setTagline] = useState(initial.tagline ?? "");
  const [palette, setPalette] = useState<BrandPalette>(initial.palette);
  const [seed, setSeed] = useState(initial.palette.primary);
  const [logos, setLogos] = useState(initial.logos);
  const missingAssets = countMissingBrandAssets(logos);
  const [busy, setBusy] = useState<LogoKind | null>(null);
  const [logoMsg, setLogoMsg] = useState<{ kind: LogoKind; text: string } | null>(null);
  const [serverIssues, setServerIssues] = useState<{ issues: PaletteIssue[]; suggestion?: BrandPalette } | null>(null);
  const [status, setStatus] = useState<{ type: "ok" | "error"; text: string } | null>(null);
  const [pending, startTransition] = useTransition();

  const allHex = COLORS.every(({ key }) => isHex(palette[key]));
  const issues = useMemo(() => (allHex ? validatePalette(palette) : []), [allHex, palette]);
  const vars = useMemo(() => (allHex ? (brandCssVars(palette) as CSSProperties) : undefined), [allHex, palette]);
  const nameOk = name.trim().length > 0 && name.trim().length <= BRAND_NAME_MAX;
  const taglineOk = tagline.trim().length <= BRAND_TAGLINE_MAX;

  const swatches = useMemo(() => Array.from(new Set([...COLORS.map(({ key }) => palette[key]).filter(isHex), ...DEFAULT_SWATCHES])).slice(0, 24), [palette]);

  const setColor = (key: PaletteKey, value: string) => {
    setServerIssues(null);
    setStatus(null);
    setPalette((p) => ({ ...p, [key]: value.trim().toLowerCase() }));
  };
  const apply = (next: BrandPalette) => {
    setServerIssues(null);
    setStatus(null);
    setPalette(next);
  };

  const save = () => {
    setStatus(null);
    startTransition(async () => {
      const res = await saveBranding({ displayName: name, tagline: tagline.trim() === "" ? null : tagline, palette });
      if (res.ok) {
        setServerIssues(null);
        setStatus({ type: "ok", text: "Marca guardada. Ya se ve en el sitio y en el panel." });
        router.refresh();
        return;
      }
      if (res.error === "contraste") {
        setServerIssues({ issues: res.issues ?? [], suggestion: res.suggestion });
        setStatus({ type: "error", text: "Hay colores que no se leen bien. Corregilos para poder guardar." });
        return;
      }
      setStatus({ type: "error", text: SAVE_ERRORS[res.error] });
    });
  };

  const [previews, setPreviews] = useState<Partial<Record<LogoKind, string>>>({});
  // Un archivo en vuelo por logo: la tarjeta de subida muestra el avance real de comprimir y guardar.
  const [queue, setQueue] = useState<Partial<Record<LogoKind, UploadedFile>>>({});
  const patchItem = (kind: LogoKind, p: Partial<UploadedFile>) => setQueue((q) => (q[kind] ? { ...q, [kind]: { ...q[kind]!, ...p } } : q));
  const dropItem = (kind: LogoKind) =>
    setQueue((q) => {
      const rest = { ...q };
      delete rest[kind];
      return rest;
    });
  const previewsRef = useRef(previews);
  useEffect(() => {
    previewsRef.current = previews;
  }, [previews]);
  useEffect(() => () => Object.values(previewsRef.current).forEach((u) => u && URL.revokeObjectURL(u)), []);

  const dropPreview = (kind: LogoKind) =>
    setPreviews((p) => {
      if (p[kind]) URL.revokeObjectURL(p[kind]!);
      const rest = { ...p };
      delete rest[kind];
      return rest;
    });

  const upload = async (kind: LogoKind, file: File | undefined) => {
    if (!file) return;
    setLogoMsg(null);
    setBusy(kind);
    // Vista previa optimista: aparece al instante, antes de comprimir y subir.
    const objectUrl = URL.createObjectURL(file);
    setPreviews((p) => {
      if (p[kind]) URL.revokeObjectURL(p[kind]!);
      return { ...p, [kind]: objectUrl };
    });
    const itemId = nextUploadId(`logo-${kind}`);
    setQueue((q) => ({ ...q, [kind]: { id: itemId, file, progress: PHASE_PROGRESS.preparing, status: "uploading", message: preparingStep(0).message } }));
    // Mensajes que rotan mientras se comprime (quieto si la persona pidió menos movimiento).
    const still = typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let tick = 0;
    const timer = still ? null : setInterval(() => patchItem(kind, preparingStep(++tick)), 1400);
    const res = await runLogoUpload(kind, file, {
      compress: (f, k) => compressLogo(f, k, maxLogoBytes),
      upload: async (k, ready) => {
        const fd = new FormData();
        fd.set("file", ready);
        return uploadBrandLogo(k, fd);
      },
      onPhase: (phase, message) => {
        if (phase !== "preparing" && timer) clearInterval(timer);
        if (phase === "uploading") patchItem(kind, { progress: PHASE_PROGRESS.uploading, message: "Guardando…" });
        if (phase === "done") patchItem(kind, { progress: PHASE_PROGRESS.done, status: "completed", message: undefined });
        if (phase === "error") patchItem(kind, { status: "error", errorMessage: message });
      },
    });
    if (timer) clearInterval(timer);
    if (res.ok) {
      setLogos((l) => ({ ...l, [kind]: res.url }));
      setLogoMsg({ kind, text: "Logo actualizado." });
      router.refresh();
      setTimeout(() => dropItem(kind), 2500);
    } else {
      dropPreview(kind);
    }
    setBusy(null);
  };

  const remove = async (kind: LogoKind) => {
    setLogoMsg(null);
    setBusy(kind);
    try {
      const res = await removeBrandLogo(kind);
      if (res.ok) {
        dropPreview(kind);
        setLogos((l) => ({ ...l, [kind]: null }));
        setLogoMsg({ kind, text: "Logo quitado." });
        router.refresh();
      } else setLogoMsg({ kind, text: res.message });
    } catch {
      setLogoMsg({ kind, text: "No pudimos quitar el logo. Probá de nuevo." });
    } finally {
      setBusy(null);
    }
  };

  const shownIssues = serverIssues?.issues.length ? serverIssues.issues : issues;
  const canSave = nameOk && taglineOk && allHex && !pending;

  return (
    <div className="grid gap-6 2xl:grid-cols-[minmax(0,1fr)_22rem]">
      <div className="@container min-w-0 space-y-6">
        {missingAssets > 0 && (
          <p role="status" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
            Faltan {missingAssets} de {TOTAL_BRAND_ASSETS} elementos de marca: completalos para que la web y el sistema muestren la identidad de la ONG.
          </p>
        )}
        <section className="grid gap-4 rounded-lg border border-neutral-200 p-4 @xl:grid-cols-2">
          <div className="space-y-1">
            <label htmlFor={`${uid}-name`} className="text-xs font-medium text-neutral-600">
              Nombre visible *
            </label>
            <input id={`${uid}-name`} className={input} value={name} maxLength={BRAND_NAME_MAX} onChange={(e) => setName(e.target.value)} aria-invalid={!nameOk} />
            <p className="text-xs text-neutral-500">Aparece en el sitio, los comprobantes, los documentos y los mails. Hasta {BRAND_NAME_MAX} caracteres.</p>
          </div>
          <div className="space-y-1">
            <label htmlFor={`${uid}-tagline`} className="text-xs font-medium text-neutral-600">
              Lema
            </label>
            <input id={`${uid}-tagline`} className={input} value={tagline} maxLength={BRAND_TAGLINE_MAX} onChange={(e) => setTagline(e.target.value)} aria-invalid={!taglineOk} />
            <p className="text-xs text-neutral-500">Una frase corta debajo del nombre. Opcional, hasta {BRAND_TAGLINE_MAX} caracteres.</p>
          </div>
        </section>

        <section className="space-y-4 rounded-lg border border-neutral-200 p-4" aria-labelledby={`${uid}-colores`}>
          <div>
            <h3 id={`${uid}-colores`} className="text-sm font-semibold">
              Colores
            </h3>
            <p className="text-xs text-neutral-500">Elegí cada color o generá toda la paleta a partir de uno. La vista previa se actualiza al instante.</p>
          </div>

          <div className="flex flex-wrap items-end gap-2 rounded-md bg-neutral-50 p-3">
            <div className="space-y-1">
              <label htmlFor={`${uid}-seed`} className="text-xs font-medium text-neutral-600">
                Tu color de marca
              </label>
              <ColorInput id={`${uid}-seed`} label="Tu color de marca" value={isHex(seed) ? seed : "#000000"} onChange={setSeed} swatches={swatches} />
            </div>
            <button type="button" className={btn} onClick={() => isHex(seed) && apply(derivePalette(seed))}>
              Generar paleta desde mi color
            </button>
          </div>

          <div className="grid gap-3 @xl:grid-cols-2">
            {COLORS.map(({ key, label }) => {
              const valid = isHex(palette[key]);
              return (
                <div key={key} className="space-y-1">
                  <label htmlFor={`${uid}-c-${key}`} className="text-xs font-medium text-neutral-600">
                    {label}
                  </label>
                  <div className="flex items-center gap-2">
                    <ColorInput label={label} value={valid ? palette[key] : "#000000"} onChange={(v) => setColor(key, v)} swatches={swatches} />
                    <input
                      id={`${uid}-c-${key}`}
                      className={`${input} font-mono`}
                      value={palette[key]}
                      maxLength={7}
                      spellCheck={false}
                      autoComplete="off"
                      aria-invalid={!valid}
                      aria-describedby={valid ? undefined : `${uid}-c-${key}-err`}
                      onChange={(e) => setColor(key, e.target.value)}
                    />
                  </div>
                  {!valid && (
                    <p id={`${uid}-c-${key}-err`} className="text-xs text-red-600">
                      Tiene que ser un color con formato #rrggbb.
                    </p>
                  )}
                </div>
              );
            })}
          </div>

          {shownIssues.length > 0 && (
            <div role="alert" className="space-y-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
              <p className="font-medium">Este color no se lee bien sobre el fondo. Te sugerimos este otro.</p>
              <ul className="list-disc space-y-0.5 pl-5">
                {shownIssues.map((i) => (
                  <li key={i.pair}>
                    {PAIR_LABEL[i.pair]}: contraste {ratioText(i.ratio, true)} a 1 (mínimo {ratioText(i.min)}).
                  </li>
                ))}
              </ul>
              <div className="flex flex-wrap gap-2">
                <button type="button" className={btn} onClick={() => apply(fixPalette(palette))}>
                  Corregir automáticamente
                </button>
                {serverIssues?.suggestion && (
                  <button type="button" className={btn} onClick={() => apply(serverIssues.suggestion!)}>
                    Usar sugerencia
                  </button>
                )}
              </div>
            </div>
          )}
        </section>

        <section className="space-y-4 rounded-lg border border-neutral-200 p-4" aria-labelledby={`${uid}-logos`}>
          <div>
            <h3 id={`${uid}-logos`} className="text-sm font-semibold">
              Logos
            </h3>
            <p className="text-xs text-neutral-500">
              PNG, JPG o WebP de cualquier peso: lo achicamos y comprimimos solos. No se aceptan SVG. Cada logo se guarda apenas lo subís.
            </p>
          </div>
          <div className="grid gap-4 @xl:grid-cols-2">
            {LOGOS.map(({ kind, label, hint }) => (
              <LogoField
                key={kind}
                id={`${uid}-logo-${kind}`}
                label={label}
                hint={hint}
                url={logos[kind]}
                preview={previews[kind] ?? null}
                name={name}
                busy={busy === kind}
                disabled={busy !== null}
                message={logoMsg?.kind === kind ? logoMsg.text : null}
                item={queue[kind]}
                onDismiss={() => dropItem(kind)}
                onFile={(f) => upload(kind, f)}
                onRemove={() => remove(kind)}
              />
            ))}
          </div>
        </section>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={save}
            disabled={!canSave}
            className="flex items-center gap-2 rounded-md bg-neutral-900 px-4 py-2 text-sm font-medium text-white hover:bg-neutral-800 disabled:opacity-60"
          >
            {pending && <Loader2 className="size-4 animate-spin" aria-hidden />}
            Guardar cambios
          </button>
          {status?.type === "error" && (
            <p role="alert" className="text-sm text-red-700">
              {status.text}
            </p>
          )}
          <SuccessFlash msg={status} ok={status?.type === "ok"} />
        </div>
      </div>

      <aside aria-label="Vista previa" className="order-first space-y-4 2xl:sticky 2xl:top-4 2xl:order-last 2xl:self-start">
        <h3 className="text-sm font-semibold">Vista previa</h3>
        {vars ? (
          <div className="grid items-start gap-4 sm:grid-cols-[minmax(0,1fr)_14rem] 2xl:grid-cols-1">
            <Preview vars={vars} name={name.trim() || "Tu ONG"} tagline={tagline.trim()} logo={logos.mark} wide label="Escritorio" />
            <Preview vars={vars} name={name.trim() || "Tu ONG"} tagline={tagline.trim()} logo={logos.mark} label="Celular" />
          </div>
        ) : (
          <p className="text-sm text-neutral-500">Corregí los colores marcados para ver la vista previa.</p>
        )}
      </aside>
    </div>
  );
}

function LogoField({
  id,
  label,
  hint,
  url,
  preview,
  name,
  busy,
  disabled,
  message,
  item,
  onDismiss,
  onFile,
  onRemove,
}: {
  id: string;
  label: string;
  hint: string;
  url: string | null;
  preview: string | null;
  name: string;
  busy: boolean;
  disabled: boolean;
  message: string | null;
  item: UploadedFile | undefined;
  onDismiss: () => void;
  onFile: (f: File | undefined) => void;
  onRemove: () => void;
}) {
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor={id} className="text-xs font-medium text-neutral-600">
          {label}
        </label>
        <span className={cn("rounded px-2 py-0.5 text-xs font-medium", url ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-700")}>
          {url ? "Cargado" : "Faltante"}
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-md border border-neutral-200 bg-neutral-50">
          <BrandGlyph name={name} url={url} className="size-full" />
          {preview && (
            // eslint-disable-next-line @next/next/no-img-element -- object URL local (vista previa optimista)
            <img key={preview} src={preview} alt="" className="absolute inset-0 size-full bg-neutral-50 object-contain animate-in fade-in zoom-in-95 duration-300 motion-reduce:animate-none" />
          )}
        </div>
        {url && (
          <button type="button" className={btn} disabled={disabled} onClick={onRemove} aria-label={`Quitar ${label.toLowerCase()}`}>
            Quitar
          </button>
        )}
      </div>
      <FileUploadCard
        compact
        id={id}
        ariaLabel={`${url ? "Cambiar" : "Subir"} ${label.toLowerCase()}`}
        dropLabel={url ? "Elegí otro archivo o arrastralo acá." : "Elegí un archivo o arrastralo acá."}
        hint="PNG, JPG o WebP."
        accept="image/png,image/jpeg,image/webp"
        disabled={disabled && !busy}
        files={item ? [item] : []}
        onFilesChange={(fs) => !busy && onFile(fs[0])}
        onFileRemove={onDismiss}
        labels={{ uploading: "Procesando…" }}
      />
      <p className="text-xs text-neutral-500">{hint}</p>
      <p role="status" aria-live="polite" className="text-xs text-neutral-700">
        {message}
      </p>
    </div>
  );
}

/** Maqueta del sitio con la paleta: las variables --color-pub-* se pisan solo dentro de este contenedor. */
function Preview({ vars, name, tagline, logo, wide, label }: { vars: CSSProperties; name: string; tagline: string; logo: string | null; wide?: boolean; label: string }) {
  return (
    <figure className="space-y-1">
      <figcaption className="text-xs font-medium text-neutral-500">{label}</figcaption>
      <div style={vars} className={`overflow-hidden rounded-lg border border-pub-line bg-white text-pub-ink ${wide ? "w-full" : "mx-auto w-56 max-w-full"}`}>
        <div className="flex items-center gap-2 border-b border-pub-line px-3 py-2">
          <span className="size-6 shrink-0">
            <BrandGlyph name={name} url={logo} className="size-full" />
          </span>
          <span className="truncate font-pub-serif text-sm font-semibold">{name}</span>
        </div>
        <div className="space-y-2 bg-pub-night px-3 py-4 text-pub-on-night">
          <p className="font-pub-serif text-base font-semibold leading-tight">{tagline || "Bienvenidos"}</p>
          <p className="text-xs text-pub-on-night-dim">Así se ve el texto secundario sobre el fondo oscuro.</p>
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full bg-pub-green-600 px-3 py-1 text-xs font-medium text-white">Quiero asociarme</span>
            <span className="text-xs font-medium text-pub-lime">Ver más</span>
          </div>
        </div>
        <div className="space-y-1.5 bg-pub-mist px-3 py-3">
          <p className="text-xs font-semibold text-pub-ink">Cómo funciona</p>
          <p className="text-xs text-pub-muted">Texto de apoyo sobre fondo claro.</p>
          <span className="inline-block rounded bg-pub-green-100 px-2 py-0.5 text-[11px] text-pub-green-800">Etiqueta</span>
        </div>
      </div>
    </figure>
  );
}
