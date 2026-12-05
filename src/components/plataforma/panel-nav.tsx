import Link from "next/link";
import type { PlatformRole } from "@/lib/platform/auth";
import { can, type Capability } from "@/lib/platform/capability-table";

const ROLE_LABEL: Record<PlatformRole, string> = { owner: "Dueño", support: "Soporte", readonly: "Solo lectura" };
const LINKS: Array<{ href: string; label: string; cap: Capability }> = [
  { href: "/plataforma", label: "ONG", cap: "tenants:read" },
  { href: "/plataforma/planes", label: "Planes", cap: "tenants:read" },
  { href: "/plataforma/alertas", label: "Alertas", cap: "alerts:read" },
  { href: "/plataforma/auditoria", label: "Auditoría", cap: "audit:read" },
];

/** Barra del panel: solo muestra lo que el rol puede leer (cada página vuelve a chequear en el servidor). */
export function PanelNav({ role, signOut }: { role: PlatformRole; signOut: () => Promise<void> }) {
  return (
    <header className="border-b border-pub-line bg-white">
      <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-4 px-4 py-3">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/miong/logo-texto.png" alt="MiONG" width={1835} height={512} className="h-8 w-auto" />
        <nav aria-label="Panel de plataforma" className="flex flex-1 flex-wrap gap-1 text-sm">
          {LINKS.filter((l) => can(role, l.cap)).map((l) => (
            <Link key={l.href} href={l.href} className="rounded-full px-3 py-1.5 text-pub-ink hover:bg-pub-mist">
              {l.label}
            </Link>
          ))}
        </nav>
        <span className="text-xs text-pub-muted">Rol: {ROLE_LABEL[role]}</span>
        <form action={signOut}>
          <button type="submit" className="rounded-full border border-pub-line px-3 py-1.5 text-sm text-pub-ink hover:bg-pub-mist">
            Salir
          </button>
        </form>
      </div>
    </header>
  );
}
