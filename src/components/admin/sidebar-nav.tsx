"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  CalendarDays,
  FileCheck,
  Inbox,
  LayoutDashboard,
  Settings,
  Stethoscope,
  Users,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";

const ICONS: Record<string, LucideIcon> = {
  panorama: LayoutDashboard,
  bandeja: Inbox,
  socios: Users,
  medicos: Stethoscope,
  turnos: CalendarDays,
  expedientes: FileCheck,
  ajustes: Settings,
};

export type NavItem = { href: string; label: string; icon: keyof typeof ICONS; badge?: "bandeja" | "turnos" | "expedientes" };
type Counts = { bandeja: number; turnos: number; expedientes: number };

const POLL_MS = 20_000;
const BASE_TITLE_RE = /^\(\d+\)\s+/;

// Menú lateral con badges numéricos rojos (animación "breathe") en las secciones con algo sin
// atender. Se actualiza solo: sondea cada 20 s, al volver a la pestaña y al navegar. Si entran
// formularios o mensajes nuevos mientras estás en la Bandeja, refresca la lista.
export function SidebarNav({ items }: { items: NavItem[] }) {
  const pathname = usePathname();
  const router = useRouter();
  const [counts, setCounts] = useState<Counts | null>(null);
  const prevBandeja = useRef<number | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/badges", { cache: "no-store" });
      if (!res.ok) return;
      const next = (await res.json()) as Counts;
      setCounts(next);
      const prev = prevBandeja.current;
      prevBandeja.current = next.bandeja;
      if (prev !== null && next.bandeja > prev && window.location.pathname.startsWith("/admin/leads")) {
        router.refresh();
      }
    } catch {
      // Sin red o sesión vencida: el badge queda como estaba.
    }
  }, [router]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga inicial por fetch
    void load();
    const t = setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, POLL_MS);
    const onVisible = () => document.visibilityState === "visible" && void load();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [load, pathname]);

  // Contador total en la pestaña del navegador: "(3) The Green God".
  const total = counts ? counts.bandeja + counts.turnos + counts.expedientes : 0;
  useEffect(() => {
    const base = document.title.replace(BASE_TITLE_RE, "");
    document.title = total > 0 ? `(${total}) ${base}` : base;
  }, [total, pathname]);

  const d = (n: number) => ({ "--d": `${n}s` }) as React.CSSProperties;

  return (
    <nav className="flex gap-1 md:mt-4 md:flex-col">
      {items.map(({ href, label, icon, badge }, i) => {
        const Icon = ICONS[icon];
        const active = href === "/admin" ? pathname === "/admin" : pathname.startsWith(href);
        const n = badge && counts ? counts[badge] : 0;
        return (
          <Link
            key={href}
            href={href}
            style={d(0.3 + i * 0.07)}
            aria-current={active ? "page" : undefined}
            className={cn(
              "tgg-rise flex items-center gap-2 rounded-md px-3 py-2 text-sm hover:bg-pub-night-2 hover:text-pub-lime",
              active && "bg-pub-night-2 text-pub-lime",
            )}
          >
            <Icon className="size-4" />
            {label}
            {n > 0 ? (
              <span
                key={n}
                role="status"
                aria-label={`${n} sin atender`}
                className="tgg-badge tgg-breathe ml-auto inline-flex min-w-5 items-center justify-center rounded-full bg-red-600 px-1.5 text-[11px] font-semibold leading-5 text-white"
              >
                {n > 99 ? "99+" : n}
              </span>
            ) : null}
          </Link>
        );
      })}
    </nav>
  );
}
