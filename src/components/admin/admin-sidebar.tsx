"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { LogOut, PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { ProfileAvatar } from "@/components/admin/profile-avatar";
import { SidebarNav, type NavGroup } from "@/components/admin/sidebar-nav";
import { usePersistentString } from "@/lib/use-persistent";
import { cn } from "@/lib/utils";

const d = (n: number) => ({ "--d": `${n}s` }) as React.CSSProperties;

// Menú lateral colapsable: expandido (con textos y secciones plegables) o compacto, solo íconos,
// para ganar espacio de pantalla. Se recuerda en este navegador. Atajo: Cmd/Ctrl + B.
// En móvil no se colapsa: sigue siendo la barra superior de siempre.
export function AdminSidebar({ brandName, markUrl, email, groups, signOut, stamp }: { brandName: string; markUrl: string | null; email: string | null; groups: NavGroup[]; signOut: () => Promise<void>; stamp?: number }) {
  const [mode, setMode] = usePersistentString("tgg-sidebar", "open");
  // En la Bandeja el menú se contrae solo para dar lugar a los chats. Se puede abrir a mano; al salir vuelve a lo que cada uno tenía guardado.
  const inInbox = usePathname().startsWith("/admin/leads");
  const [inboxOpen, setInboxOpen] = useState(false);
  const [wasInbox, setWasInbox] = useState(inInbox);
  if (wasInbox !== inInbox) {
    setWasInbox(inInbox);
    setInboxOpen(false);
  }
  const rail = inInbox ? !inboxOpen : mode === "rail";
  const toggle = () => (inInbox ? setInboxOpen((v) => !v) : setMode(rail ? "open" : "rail"));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "b") {
        const t = e.target as HTMLElement | null;
        if (t && (t.isContentEditable || /^(input|textarea|select)$/i.test(t.tagName))) return;
        e.preventDefault();
        toggle();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rail, inInbox, setMode]);

  return (
    <aside
      style={d(0)}
      data-rail={rail ? "true" : undefined}
      className={cn(
        "tgg-slide-x hidden flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-pub-line-dark bg-pub-night p-4 text-pub-on-night md:flex",
        "md:sticky md:top-3 md:m-3 md:max-h-[calc(100dvh-1.5rem)] md:flex-col md:flex-nowrap md:items-stretch md:justify-start md:self-start md:overflow-y-auto md:overflow-x-hidden md:rounded-2xl md:border md:shadow-lg md:shadow-black/20",
        "md:transition-[width,padding] md:duration-300 md:ease-[cubic-bezier(.22,1,.36,1)]",
        rail ? "md:w-[4.5rem] md:px-2" : "md:w-60",
      )}
    >
      <div style={d(0.2)} className={cn("tgg-rise flex items-center gap-3", rail ? "md:flex-col md:gap-3" : "")}>
        <ProfileAvatar name={brandName} markUrl={markUrl} className={cn("size-10", rail ? "md:size-10" : "")} />
        <div className={cn("min-w-0 flex-1", rail && "md:hidden")}>
          <p className="truncate text-sm font-semibold">{brandName}</p>
          <p className="truncate text-xs text-pub-on-night-dim">{email}</p>
        </div>
        <button
          type="button"
          onClick={toggle}
          aria-label={rail ? "Expandir menú" : "Contraer menú"}
          aria-pressed={rail}
          title={`${rail ? "Expandir" : "Contraer"} menú (Ctrl/Cmd + B)`}
          className="hidden size-8 shrink-0 items-center justify-center rounded-lg text-pub-on-night-dim transition-colors hover:bg-pub-night-2 hover:text-pub-lime focus-visible:outline-2 focus-visible:outline-pub-lime md:flex"
        >
          {rail ? <PanelLeftOpen className="size-4" /> : <PanelLeftClose className="size-4" />}
        </button>
      </div>

      <SidebarNav groups={groups} rail={rail} brandName={brandName} stamp={stamp} />

      <form action={signOut} style={d(0.7)} className="tgg-rise md:mt-3 md:border-t md:border-pub-line-dark md:pt-2">
        <button
          type="submit"
          title={rail ? "Cerrar sesión" : undefined}
          className={cn(
            "flex items-center gap-2 rounded-md px-3 py-2 text-sm text-pub-on-night-dim hover:bg-pub-night-2 hover:text-pub-lime",
            rail && "md:w-full md:justify-center md:px-0",
          )}
        >
          <LogOut className="size-4 shrink-0" />
          <span className={cn(rail && "md:hidden")}>Cerrar sesión</span>
        </button>
      </form>
    </aside>
  );
}
