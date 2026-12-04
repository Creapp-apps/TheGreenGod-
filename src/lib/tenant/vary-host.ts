import http, { type ServerResponse } from "node:http";

/**
 * `Vary: Host` en todas las respuestas del servidor Node (spec §6.5): la misma URL devuelve contenido de otra ONG
 * según el Host, así que una caché compartida tiene que separar por Host.
 *
 * Por qué acá y no en el proxy ni en `headers()` de next.config: Next 16 hace `res.setHeader('Vary', ...)` al
 * renderizar una página del App Router (next/dist/build/templates/app-page-runtime.js) y pisa lo que haya puesto
 * antes el proxy o la configuración (verificado con `next start`: ninguno de los dos sobrevive). El `Accept-Encoding`
 * que agrega la compresión sí se suma después, porque se agrega al escribir las cabeceras. Este parche hace lo mismo:
 * agrega `Host` en `writeHead`, el último punto antes de que salgan las cabeceras.
 * Se excluyen los recursos con hash (`/_next/static`, `/_next/image`): son idénticos para todas las ONG.
 */
const SKIP_PATH = /^\/_next\/(static|image)(\/|\?|$)/;
const PATCHED = Symbol.for("miong.varyHostPatched");
const HAS_HOST = /(^|,)\s*(host|\*)\s*(,|$)/i;

type Proto = { writeHead: (...a: unknown[]) => unknown; [PATCHED]?: boolean };

/** Suma `Host` a un valor de Vary existente (sin duplicar). */
export function withHostVary(current: string | number | string[] | undefined): string {
  const value = Array.isArray(current) ? current.join(", ") : current === undefined ? "" : String(current);
  if (HAS_HOST.test(value)) return value;
  return value.trim() === "" ? "Host" : `${value}, Host`;
}

export function patchVaryHost(proto: Proto = http.ServerResponse.prototype as unknown as Proto): void {
  if (proto[PATCHED]) return;
  proto[PATCHED] = true;
  const original = proto.writeHead;
  proto.writeHead = function (this: ServerResponse, ...args: unknown[]) {
    try {
      const url = (this.req as { url?: string } | undefined)?.url ?? "";
      if (!this.headersSent && !SKIP_PATH.test(url)) {
        // Las cabeceras pasadas a writeHead() (objeto o lista plana) pisan a las de setHeader(): se cambia ahí si traen Vary.
        const given = args.find((a) => a && typeof a === "object" && !Array.isArray(a)) as Record<string, unknown> | undefined;
        const key = given ? Object.keys(given).find((k) => k.toLowerCase() === "vary") : undefined;
        if (given && key) given[key] = withHostVary(given[key] as string);
        else this.setHeader("Vary", withHostVary(this.getHeader("vary")));
      }
    } catch {
      // Nunca romper una respuesta por esto.
    }
    return original.apply(this, args);
  };
}
