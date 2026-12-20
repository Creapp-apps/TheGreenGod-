import type { NextConfig } from "next";

// Fotos del catálogo: se sirven desde el Storage público de Supabase.
const supabaseHost = (() => {
  try {
    return new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").hostname;
  } catch {
    return null;
  }
})();

const nextConfig: NextConfig = {
  // No anunciar el framework en cada respuesta (x-powered-by): una pista menos para el reconocimiento.
  poweredByHeader: false,
  // Solo para scripts/verify-cache-headers.sh: compila en otra carpeta y no pisa el .next del `next dev` del usuario.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  // Probar desde el celular en la red local (dev): sin esto Next bloquea los recursos de desarrollo.
  allowedDevOrigins: ["192.168.*.*"],
  // Archivos que se suben desde el panel por server action. OJO: en Vercel las funciones rechazan con 413 los pedidos de
  // más de ~4,5 MB, sin importar este límite: los archivos grandes (documentos de la ONG, adjuntos de socios) suben
  // directo a Storage con URL firmada (createUploadUrl en src/lib/tenant/storage.ts).
  // El límite es GLOBAL (no se puede fijar por action), así que no baja a 1 MB. Los logos de Ajustes → Marca (512 KB)
  // se acotan en la action (uploadBrandLogo) sobre File.size, antes de leer los bytes, y de nuevo en uploadBrandAsset.
  experimental: { serverActions: { bodySizeLimit: "12mb" } },
  images: {
    remotePatterns: supabaseHost
      ? [{ protocol: "https", hostname: supabaseHost, pathname: "/storage/v1/object/public/**" }]
      : [],
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  // Pantallas con enlaces de un solo uso: el token de la URL no se manda como Referer ni queda en caché.
  async headers() {
    const noLeak = [
      { key: "Referrer-Policy", value: "no-referrer" },
      { key: "Cache-Control", value: "no-store" },
    ];
    // Panel de plataforma (superadmin, spec §21 P3): no se indexa ni se guarda en caché.
    const platform = [...noLeak, { key: "X-Robots-Tag", value: "noindex, nofollow" }];
    // Cabeceras de seguridad para todo el sitio. Las rutas de abajo pueden pisar alguna (p. ej. Referrer-Policy).
    const baseSecurity = [
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      { key: "X-Frame-Options", value: "SAMEORIGIN" },
      // Cámara y micrófono solo del propio sitio; el resto de capacidades sensibles, apagadas.
      { key: "Permissions-Policy", value: "camera=(self), microphone=(self), geolocation=(), payment=(), usb=()" },
      // SOLO REPORTE: no bloquea nada. Mirar la consola del navegador (violaciones) y ajustar antes de pasar a Content-Security-Policy.
      {
        key: "Content-Security-Policy-Report-Only",
        value: [
          "default-src 'self'",
          "script-src 'self' 'unsafe-inline'",
          "style-src 'self' 'unsafe-inline'",
          "img-src 'self' data: blob: https://*.supabase.co",
          "font-src 'self' data:",
          "media-src 'self' blob: https://*.supabase.co",
          "connect-src 'self' https://*.supabase.co wss://*.supabase.co",
          "worker-src 'self' blob:",
          "object-src 'none'",
          "base-uri 'self'",
          "form-action 'self'",
          "frame-ancestors 'self'",
        ].join("; "),
      },
    ];
    return [
      { source: "/:path*", headers: baseSecurity },
      // El service worker no se guarda en caché (se actualiza apenas se publica) y puede controlar todo el sitio.
      { source: "/sw.js", headers: [{ key: "Cache-Control", value: "no-cache, no-store, must-revalidate" }, { key: "Service-Worker-Allowed", value: "/" }] },
      // El panel no se puede incrustar en otro sitio (clickjacking), en especial la pantalla «MCP Conexión».
      { source: "/admin/:path*", headers: [{ key: "X-Frame-Options", value: "DENY" }, { key: "Content-Security-Policy", value: "frame-ancestors 'none'" }] },
      { source: "/recuperar", headers: noLeak },
      { source: "/invitacion/:token*", headers: noLeak },
      { source: "/plataforma", headers: platform },
      { source: "/plataforma/:path*", headers: platform },
    ];
  },
  async redirects() {
    return [
      // El wizard /tramitar-reprocann fue reemplazado por el funnel /asociarme.
      { source: "/tramitar-reprocann", destination: "/asociarme", permanent: true },
      // La sección "Leads" se unificó en la Bandeja.
      { source: "/admin/leads-lista", destination: "/admin/leads", permanent: true },
    ];
  },
};

export default nextConfig;
