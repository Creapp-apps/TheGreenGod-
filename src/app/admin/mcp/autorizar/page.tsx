import { headers } from "next/headers";
import { OAuthScreen } from "@/components/admin/mcp/oauth-screen";
import { requireStaff } from "@/lib/auth/roles";
import { getBranding } from "@/lib/brand/branding";
import { CONSIDERACIONES, CONSIDERACIONES_VERSION } from "@/lib/mcp/consideraciones";
import { checkAuthorize } from "@/lib/mcp/oauth/flow";
import { getMcpSettings } from "@/lib/mcp/settings";

export const dynamic = "force-dynamic";

const ROLE_LABEL: Record<string, string> = { presidente: "Presidente", administracion: "Administración", tesoreria: "Tesorería", medico: "Médico" };
const BAD: Record<string, string> = {
  cliente_invalido: "El asistente que pide la conexión no está registrado correctamente.",
  redireccion_invalida: "La dirección de regreso no coincide con la registrada.",
  tipo_invalido: "El pedido de conexión no es válido.",
  pkce_invalido: "El pedido de conexión no incluye la protección necesaria.",
  recurso_invalido: "El pedido apunta a otro servidor.",
  state_invalido: "El pedido de conexión no es válido.",
};

// Autorización de un asistente que se conecta solo (OAuth). El pedido se valida entero acá y de nuevo al aprobar.
export default async function AutorizarPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const me = await requireStaff();
  const raw = await searchParams;
  const q: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw)) if (typeof v === "string") q[k] = v;
  const h = await headers();
  const host = h.get("host") ?? "";
  const origin = `${h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https")}://${host}`;
  const check = checkAuthorize(q, origin);
  const box = (text: string) => <p className="mx-auto mt-10 max-w-md rounded-lg border border-neutral-200 p-4 text-sm">{text}</p>;
  if (!check.ok) return box(BAD[check.error] ?? "El pedido de conexión no es válido. Volvé al asistente y probá de nuevo.");
  const settings = await getMcpSettings(me.tenantId);
  if (!settings.enabled) return box("El MCP está apagado en esta organización. Pedile a Presidencia que lo active en la sección MCP.");
  const brand = await getBranding();
  const dest = new URL(check.req.redirectUri);
  return (
    <OAuthScreen
      params={q}
      clientName={check.req.client.name}
      destination={dest.host}
      orgName={brand.displayName}
      logoUrl={brand.logoWordmarkUrl ?? brand.logoMarkUrl}
      person={me.full_name ?? "Sin nombre"}
      roleLabel={ROLE_LABEL[me.role] ?? me.role}
      version={CONSIDERACIONES_VERSION}
      items={CONSIDERACIONES}
    />
  );
}
