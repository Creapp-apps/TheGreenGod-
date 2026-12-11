import { NextResponse, type NextRequest } from "next/server";
import { getVerifiedProfile } from "@/lib/auth/roles";
import { can } from "@/lib/auth/permissions";
import { getTenantDb } from "@/lib/tenant/db";
import { getMetaCreds } from "@/lib/integrations/meta";
import { GRAPH_BASE } from "@/lib/meta/send";
import { WA_MEDIA_PREFIX } from "@/lib/meta/whatsapp-inbound";

export const dynamic = "force-dynamic";

// Adjuntos de la bandeja (foto, audio, video, archivo). WhatsApp no da una URL pública: guardamos el id de media
// (`wa:<id>`) y acá se baja con el token de la ONG. Instagram trae una URL del CDN de Meta, que se baja del lado
// servidor (solo hosts de Meta). Se reenvía Range: Safari no reproduce audio/video sin respuestas parciales.
const META_CDN = /(^|\.)(fbcdn\.net|cdninstagram\.com|fbsbx\.com|facebook\.com|whatsapp\.net)$/i;

const PASS = ["content-type", "content-length", "content-range", "accept-ranges"] as const;

export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const profile = await getVerifiedProfile();
  if (!profile || !profile.active || !can(profile.role, "bandeja")) return NextResponse.json({ error: "no_autorizado" }, { status: 401 });
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "no_encontrado" }, { status: 404 });

  // Scoped a la ONG de la sesión: un id de otra ONG no existe acá.
  const { data: msg } = await getTenantDb(profile.tenantId).from("messages").select("media_url").eq("id", id).maybeSingle();
  const ref = msg?.media_url;
  if (!ref) return NextResponse.json({ error: "sin_archivo" }, { status: 404 });

  const range = req.headers.get("range");
  const rangeHeader: Record<string, string> = range ? { Range: range } : {};

  let upstream: Response;
  try {
    if (ref.startsWith(WA_MEDIA_PREFIX)) {
      const creds = await getMetaCreds(profile.tenantId);
      if (!creds) return NextResponse.json({ error: "sin_integracion" }, { status: 409 });
      const auth = { Authorization: `Bearer ${creds.graphToken}` };
      const meta = await fetch(`${GRAPH_BASE}/${encodeURIComponent(ref.slice(WA_MEDIA_PREFIX.length))}`, { headers: auth });
      const info = (await meta.json().catch(() => ({}))) as { url?: string };
      if (!meta.ok || !info.url) return NextResponse.json({ error: "archivo_no_disponible" }, { status: 410 });
      const u = new URL(info.url);
      if (u.protocol !== "https:" || !META_CDN.test(u.hostname)) return NextResponse.json({ error: "origen_invalido" }, { status: 502 });
      upstream = await fetch(u, { headers: { ...auth, ...rangeHeader } });
    } else {
      const u = new URL(ref);
      if (u.protocol !== "https:" || !META_CDN.test(u.hostname)) return NextResponse.json({ error: "origen_invalido" }, { status: 502 });
      upstream = await fetch(u, { headers: rangeHeader });
    }
  } catch {
    return NextResponse.json({ error: "archivo_no_disponible" }, { status: 502 });
  }
  if (!upstream.ok && upstream.status !== 206) return NextResponse.json({ error: "archivo_no_disponible" }, { status: 410 });

  const headers = new Headers({ "Cache-Control": "private, max-age=3600", "X-Content-Type-Options": "nosniff" });
  for (const h of PASS) {
    const v = upstream.headers.get(h);
    if (v) headers.set(h, v);
  }
  if (!headers.has("accept-ranges")) headers.set("accept-ranges", "bytes");
  return new Response(upstream.body, { status: upstream.status, headers });
}
