import type { ReactNode } from "react";
import { requirePlatformAdmin } from "@/lib/platform/auth";
import { PanelNav } from "@/components/plataforma/panel-nav";
import { platformSignOut } from "../login/actions";

// Barra del panel. La navegación no protege: cada página y cada acción vuelve a exigir su capacidad en el servidor.
export default async function PanelLayout({ children }: { children: ReactNode }) {
  const admin = await requirePlatformAdmin();
  return (
    <div className="min-h-dvh bg-pub-mist font-pub-sans">
      <PanelNav role={admin.role} signOut={platformSignOut} />
      <main className="mx-auto max-w-5xl space-y-4 px-4 py-6">{children}</main>
    </div>
  );
}
