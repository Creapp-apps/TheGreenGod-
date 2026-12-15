"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { ChevronLeft, ChevronRight, Eye, Loader2, RotateCcw, RotateCw, X, ZoomIn, ZoomOut } from "lucide-react";

export type PreviewItem = {
  name: string;
  mime: string;
  /** Archivo local (todavía no subido). */
  file?: File;
  /** Documento ya guardado: pide la URL firmada al abrirlo. */
  load?: () => Promise<string | null>;
};

/**
 * URL local de un archivo. Se crea y se libera dentro del mismo efecto: con useMemo + cleanup, el modo estricto de React
 * liberaba la URL antes de usarla y la imagen salía rota.
 */
export function useObjectUrl(file?: File | null): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!file) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- sincroniza un recurso del navegador (URL de objeto)
      setUrl(null);
      return;
    }
    const u = URL.createObjectURL(file);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [file]);
  return url;
}

/** PDF dibujado página por página, a todo el ancho y sin la barra del visor del navegador: sirve para leer y comparar. */
function PdfPages({ src, name }: { src: string; name: string }) {
  const host = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<"cargando" | "listo" | "error">("cargando");
  useEffect(() => {
    let alive = true;
    const el = host.current;
    (async () => {
      try {
        const bytes = new Uint8Array(await (await fetch(src)).arrayBuffer());
        const { getDocumentProxy } = await import("unpdf");
        const pdf = await getDocumentProxy(bytes);
        if (!alive || !el) return;
        el.replaceChildren();
        for (let n = 1; n <= pdf.numPages; n++) {
          const page = await pdf.getPage(n);
          const viewport = page.getViewport({ scale: 2 });
          const canvas = document.createElement("canvas");
          canvas.width = Math.round(viewport.width);
          canvas.height = Math.round(viewport.height);
          canvas.className = "mb-3 block h-auto w-full rounded bg-white shadow-sm";
          canvas.setAttribute("role", "img");
          canvas.setAttribute("aria-label", `${name}, página ${n} de ${pdf.numPages}`);
          const ctx = canvas.getContext("2d");
          if (!ctx) throw new Error("canvas");
          el.appendChild(canvas);
          await page.render({ canvas, canvasContext: ctx, viewport }).promise;
          if (!alive) return;
          if (n === 1) setState("listo");
        }
        setState("listo");
      } catch {
        if (alive) setState("error");
      }
    })();
    return () => {
      alive = false;
    };
  }, [src, name]);
  return (
    <div>
      {state === "cargando" ? <div className="flex h-40 items-center justify-center"><Loader2 className="size-5 animate-spin text-neutral-400" /></div> : null}
      {state === "error" ? (
        <p className="p-6 text-center text-sm text-neutral-600">No pudimos mostrar el PDF acá. <a href={src} target="_blank" rel="noopener noreferrer" className="underline">Abrirlo en otra pestaña</a>.</p>
      ) : null}
      <div ref={host} />
    </div>
  );
}

const isPdf = (i: PreviewItem) => i.mime === "application/pdf" || i.name.toLowerCase().endsWith(".pdf");

/**
 * Visor para contrastar un documento con los datos cargados. En pantallas anchas queda a un costado, sin tapar ni bloquear el
 * formulario; en pantallas chicas se abre en el centro. Permite girar la foto (para las que llegan al revés), ampliar y pasar de una a otra.
 */
export function DocPreview({ items, start = 0, onClose }: { items: PreviewItem[]; start?: number; onClose: () => void }) {
  const [index, setIndex] = useState(Math.min(start, items.length - 1));
  const [rot, setRot] = useState<Record<number, number>>({});
  const [zoom, setZoom] = useState(1);
  const [remote, setRemote] = useState<Record<number, string | null>>({});
  const item = items[index];
  const local = useObjectUrl(item?.file);
  useEffect(() => {
    if (!item?.load || item.file || remote[index] !== undefined) return;
    let alive = true;
    item.load().then((u) => alive && setRemote((r) => ({ ...r, [index]: u })), () => alive && setRemote((r) => ({ ...r, [index]: null })));
    return () => { alive = false; };
  }, [item, index, remote]);

  const close = useCallback(() => onClose(), [onClose]);
  useEffect(() => {
    // Escape cierra solo el visor (en captura, para que no cierre también el panel de atrás).
    const h = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      e.preventDefault();
      close();
    };
    window.addEventListener("keydown", h, true);
    return () => window.removeEventListener("keydown", h, true);
  }, [close]);

  if (!item) return null;
  const src = local ?? remote[index] ?? null;
  const loading = !src && remote[index] === undefined && Boolean(item.load);
  const deg = rot[index] ?? 0;
  const quarter = deg % 180 !== 0;
  const turn = (d: number) => setRot((r) => ({ ...r, [index]: (((r[index] ?? 0) + d) % 360 + 360) % 360 }));
  const go = (n: number) => { setIndex(n); setZoom(1); };
  const btn = "rounded-md p-1.5 text-neutral-600 hover:bg-neutral-100 disabled:opacity-40";

  return (
    <div className="pointer-events-none fixed inset-0 z-[90] flex items-center justify-center lg:justify-start lg:pl-6">
      <motion.div aria-hidden className="pointer-events-auto absolute inset-0 bg-black/30 lg:hidden" initial={{ opacity: 0 }} animate={{ opacity: 1 }} onClick={close} />
      <motion.div
        role="dialog"
        aria-label={`Vista previa: ${item.name}`}
        className={`pointer-events-auto relative flex max-h-[92vh] ${isPdf(item) ? "w-[min(96vw,780px)]" : "w-[min(94vw,560px)]"} flex-col overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-2xl`}
        initial={{ opacity: 0, x: -40 }}
        animate={{ opacity: 1, x: 0 }}
        exit={{ opacity: 0, x: -40 }}
        transition={{ type: "tween", duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
      >
        <div className="flex items-center gap-1 border-b border-neutral-100 px-3 py-2">
          <p className="min-w-0 flex-1 truncate text-sm font-medium">{item.name}{items.length > 1 ? <span className="ml-2 text-xs font-normal text-neutral-500">{index + 1} de {items.length}</span> : null}</p>
          {items.length > 1 ? (
            <>
              <button type="button" className={btn} onClick={() => go((index + items.length - 1) % items.length)} aria-label="Anterior"><ChevronLeft className="size-4" /></button>
              <button type="button" className={btn} onClick={() => go((index + 1) % items.length)} aria-label="Siguiente"><ChevronRight className="size-4" /></button>
            </>
          ) : null}
          {!isPdf(item) ? (
            <>
              <button type="button" className={btn} onClick={() => turn(-90)} aria-label="Girar a la izquierda"><RotateCcw className="size-4" /></button>
              <button type="button" className={btn} onClick={() => turn(90)} aria-label="Girar a la derecha"><RotateCw className="size-4" /></button>
            </>
          ) : null}
          {src ? (
            <>
              <button type="button" className={btn} onClick={() => setZoom((z) => Math.max(1, z - 0.5))} disabled={zoom <= 1} aria-label="Alejar"><ZoomOut className="size-4" /></button>
              <button type="button" className={btn} onClick={() => setZoom((z) => Math.min(3, z + 0.5))} disabled={zoom >= 3} aria-label="Acercar"><ZoomIn className="size-4" /></button>
            </>
          ) : null}
          <button type="button" className={btn} onClick={close} aria-label="Cerrar la vista previa"><X className="size-4" /></button>
        </div>
        <div className={`flex-1 overflow-auto bg-neutral-100 p-3 ${isPdf(item) ? "min-h-[60vh]" : "min-h-[280px]"}`}>
          {loading ? (
            <div className="flex h-64 items-center justify-center"><Loader2 className="size-5 animate-spin text-neutral-400" /></div>
          ) : !src ? (
            <p className="p-6 text-center text-sm text-neutral-500">No se pudo abrir el archivo.</p>
          ) : isPdf(item) ? (
            <div style={{ width: `${zoom * 100}%` }}><PdfPages key={src} src={src} name={item.name} /></div>
          ) : (
            <div className="flex min-h-64 items-center justify-center" style={{ width: `${zoom * 100}%` }}>
              {/* eslint-disable-next-line @next/next/no-img-element -- archivo local o URL firmada */}
              <img src={src} alt={item.name} className="rounded-lg object-contain transition-transform duration-200" style={{ transform: `rotate(${deg}deg)`, maxWidth: quarter ? "min(60vh, 100%)" : "100%", maxHeight: quarter ? "min(480px, 100%)" : "66vh" }} />
            </div>
          )}
        </div>
      </motion.div>
    </div>
  );
}

/** Estado del visor para un componente: `open(items, index)` y `node` para renderizar. */
export function useDocPreview() {
  const [state, setState] = useState<{ items: PreviewItem[]; start: number } | null>(null);
  const open = useCallback((items: PreviewItem[], start = 0) => setState({ items, start }), []);
  const node = <AnimatePresence>{state ? <DocPreview key="doc-preview" items={state.items} start={state.start} onClose={() => setState(null)} /> : null}</AnimatePresence>;
  return { open, node };
}

/** Botón «Ver» para las filas de documentos. */
export function PreviewButton({ onClick, label = "Ver" }: { onClick: () => void; label?: string }) {
  return (
    <button type="button" onClick={onClick} className="flex items-center gap-1 rounded-md border border-neutral-300 px-2.5 py-1 text-xs hover:bg-white" aria-label={`${label} el documento`}>
      <Eye className="size-3.5" aria-hidden /> {label}
    </button>
  );
}
