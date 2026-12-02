"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  CalendarDays,
  FileCheck,
  Inbox,
  Leaf,
  Package,
  LayoutDashboard,
  Settings,
  Stethoscope,
  Users,
  Boxes,
  Receipt,
  ShoppingCart,
  Wallet,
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
  dispensario: Package,
  catalogo: Leaf,
  caja: Wallet,
  cuotas: Receipt,
  insumos: Boxes,
  compras: ShoppingCart,
};

export type NavItem = { href: string; label: string; icon: keyof typeof ICONS; badge?: "bandeja" | "turnos" | "expedientes" };
export type NavGroup = { label: string; items: NavItem[] };
type Counts = { bandeja: number; turnos: number; expedientes: number };

const POLL_MS = 20_000;
const BASE_TITLE_RE = /^\(\d+\)\s+/;

// Menú lateral con badges numéricos rojos (animación "breathe") en las secciones con algo sin
// atender. Se actualiza solo: sondea cada 20 s, al volver a la pestaña y al navegar. Si entran
// formularios o mensajes nuevos mientras estás en la Bandeja, refresca la lista.
export function SidebarNav({ groups }: { groups: NavGroup[] }) {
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

  // Un ítem está activo si su ruta es la coincidencia más larga del pathname
  // (así /admin/finanzas no queda activo estando en /admin/finanzas/cuotas).
  const allHrefs = groups.flatMap((g) => g.items.map((i) => i.href));
  const activeHref = allHrefs
    .filter((h) => (h === "/admin" ? pathname === "/admin" : pathname === h || pathname.startsWith(`${h}/`)))
    .sort((a, b) => b.length - a.length)[0];

  let idx = 0;
  return (
    <nav aria-label="Secciones del panel" className="order-last flex w-full gap-1 overflow-x-auto pb-1 md:order-none md:mt-3 md:w-auto md:flex-col md:gap-4 md:overflow-visible md:pb-0">
      {groups.map((group) => (
        <div key={group.label} className="contents md:flex md:flex-col md:gap-1">
          <p
            style={d(0.3 + idx * 0.07)}
            className="tgg-rise hidden px-3 pt-1 text-[11px] font-semibold uppercase tracking-wider text-pub-on-night-dim/70 md:block"
          >
            {group.label}
          </p>
          {group.items.map(({ href, label, icon, badge }) => {
            const Icon = ICONS[icon];
            const active = href === activeHref;
            const n = badge && counts ? counts[badge] : 0;
            const i = idx++;
            return (
              <Link
                key={href}
                href={href}
                style={d(0.3 + i * 0.07)}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "tgg-rise flex shrink-0 items-center gap-2.5 whitespace-nowrap rounded-lg px-3 py-2 text-sm transition-colors hover:bg-pub-night-2 hover:text-pub-lime",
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
        </div>
      ))}
    </nav>
  );
}
