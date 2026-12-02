import type { SlotConfig } from "@/lib/landing/media";

type Props = {
  src: string;
  cfg: Pick<SlotConfig, "fx" | "fy" | "zoom" | "blur">;
  alt?: string;
  className?: string;
  priority?: boolean;
  onLoad?: React.ReactEventHandler<HTMLImageElement>;
};

/**
 * Foto que llena su contenedor (que debe ser `relative overflow-hidden`) con el encuadre
 * elegido: punto focal en % y zoom. Es solo CSS, así el mismo encuadre se ve igual en
 * cualquier proporción (escritorio, móvil, panel angosto del acordeón) y la vista previa
 * del admin coincide con lo que muestra el sitio.
 */
export function FocalImage({ src, cfg, alt = "", className = "", priority, onLoad }: Props) {
  const z = cfg.zoom;
  return (
    // eslint-disable-next-line @next/next/no-img-element -- recorte por CSS; la foto ya viene en WebP
    <img
      src={src}
      alt={alt}
      aria-hidden={alt ? undefined : true}
      draggable={false}
      decoding="async"
      loading={priority ? "eager" : "lazy"}
      fetchPriority={priority ? "high" : undefined}
      onLoad={onLoad}
      className={`absolute max-w-none select-none object-cover ${className}`}
      style={{
        width: `${z * 100}%`,
        height: `${z * 100}%`,
        left: `${-(z - 1) * cfg.fx}%`,
        top: `${-(z - 1) * cfg.fy}%`,
        objectPosition: `${cfg.fx}% ${cfg.fy}%`,
        // El desenfoque difumina el borde: se agranda un poco para que no asome el fondo.
        ...(cfg.blur > 0
          ? { filter: `blur(${cfg.blur}px)`, transform: `scale(${1 + cfg.blur * 0.012})`, transformOrigin: `${cfg.fx}% ${cfg.fy}%` }
          : null),
      }}
    />
  );
}
