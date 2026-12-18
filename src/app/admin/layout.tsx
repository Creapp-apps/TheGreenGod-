import type { Metadata, Viewport } from "next";
import { PwaRegister } from "@/components/pwa/pwa-register";
import { InstallPrompt } from "@/components/pwa/install-prompt";
import { ResumeRefresh } from "@/components/admin/resume-refresh";
import { BrandStyle } from "@/components/brand/brand-style";
import { MobileTableLabels } from "@/components/admin/mobile-table-labels";
import { AdminDial } from "@/components/admin/admin-dial";
import { AdminSidebar } from "@/components/admin/admin-sidebar";
import { navFor } from "@/components/admin/nav-config";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { isMobileRequest } from "@/lib/mcp/mobile-device";
import { Chrome } from "@/components/admin/chrome-gate";
import { IdleGuard } from "@/components/admin/idle-guard";
import { getSessionId, getSessionProfile, requireStaff } from "@/lib/auth/roles";
import { checkPanelActivity } from "@/lib/mcp/session-guard";
import { loginEmailOf } from "@/lib/identity/users";
import { getBranding } from "@/lib/brand/branding";
import { brandIdentity } from "@/lib/brand/identity";
import { brandMetadata } from "@/lib/brand/metadata";
import { signOut } from "@/app/login/actions";

// Título con el nombre de la ONG del pedido y su favicon; el panel nunca se indexa.
export async function generateMetadata(): Promise<Metadata> {
  const branding = await getBranding();
  const base = brandMetadata(branding);
  return {
    ...base,
    icons: { ...(base.icons as object), apple: "/api/pwa-icon?s=180" },
    // App instalada (iOS «Agregar a inicio»): abre en pantalla completa con el nombre de la ONG.
    appleWebApp: { capable: true, title: brandIdentity(branding).name, statusBarStyle: "default" },
    robots: { index: false, follow: false },
  };
}

// Color de la barra del sistema = verde de la ONG; `cover` deja usar el área segura del celular (muesca y barra de gestos).
export async function generateViewport(): Promise<Viewport> {
  return { themeColor: (await getBranding()).palette.primary, viewportFit: "cover" };
}

// Acceso: staff activo (todo rol salvo Paciente). Cada sección se protege además en su
// propia página con requirePermission.
export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const staff = await requireStaff();
  // Inactividad de la sesión, medida en el servidor: pasado el límite se cierra la sesión (y se cortan las conexiones MCP).
  // `redirect` va fuera de todo try/catch.
  // En el celular no se cierra la sesión por inactividad (apaga las notificaciones).
  const mobile = isMobileRequest(await headers());
  let redirectIdle = false;
  let idleMin = 30;
  try {
    const r = await checkPanelActivity({ tenantId: staff.tenantId, userId: staff.id, sessionId: await getSessionId(), touch: false, mobile });
    idleMin = r.sessionIdleMin;
    if (r.expired) redirectIdle = true;
  } catch {
    console.error("[admin] no se pudo comprobar la actividad del panel");
  }
  if (redirectIdle) redirect("/api/panel/cerrar-sesion?motivo=inactividad");
  const brand = brandIdentity(await getBranding());
  const profile = await getSessionProfile();
  // El email de Auth es un alias interno: se muestra el email de ingreso real (tenant_users); si no hay, ninguno.
  const email = profile ? await loginEmailOf(profile.tenantId, profile.id) : null;

  // Entrada secuencial (solo al montar el layout, o sea tras el login): sidebar,
  // marca, ítems del menú uno por uno, y por último el contenido.
  const d = (n: number) => ({ "--d": `${n}s` }) as React.CSSProperties;
  // Menú según los permisos del rol (las páginas y acciones también los exigen).
  const groups = profile && profile.active ? navFor(profile.role) : [];

  return (
    <div className="admin-theme flex min-h-dvh flex-col md:flex-row">
      <BrandStyle />
      <Chrome>
        <AdminSidebar brandName={brand.name} markUrl={brand.markUrl} email={email} groups={groups} signOut={signOut} stamp={Date.now()} />
      </Chrome>
      <MobileTableLabels />
      <IdleGuard limitMin={idleMin} disabled={mobile} />
      <PwaRegister />
      <Chrome>
        <InstallPrompt />
      </Chrome>
      <ResumeRefresh />
      <Chrome>
        <AdminDial email={email} groups={groups} signOut={signOut} />
      </Chrome>
      <main style={d(0.45)} className="tgg-rise min-w-0 flex-1 p-4 has-[[data-gate]]:p-0 md:p-6 md:has-[[data-gate]]:p-0">
        {children}
      </main>
    </div>
  );
}
