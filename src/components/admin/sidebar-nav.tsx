"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Plug,
  CalendarDays,
  FileCheck,
  Inbox,
  Leaf,
  Package,
  LayoutDashboard,
  Bell,
  Settings,
  Stethoscope,
  Users,
  Boxes,
  Receipt,
  ShoppingBag,
  ShoppingCart,
  Wallet,
  ClipboardList,
  Columns3,
  HeartPulse,
  type LucideIcon,
} from "lucide-react";
import { ChevronDown, ChevronsDownUp, ChevronsUpDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { usePersistentString } from "@/lib/use-persistent";

const ICONS: Record<string, LucideIcon> = {
  panorama: LayoutDashboard,
  bandeja: Inbox,
  socios: Users,
  pacientes: HeartPulse,
  incorporacion: Columns3,
  medicos: Stethoscope,
  turnos: CalendarDays,
  expedientes: FileCheck,
  ajustes: Settings,
  dispensario: Package,
  pedidos: ShoppingBag,
  catalogo: Leaf,
  caja: Wallet,
  cuotas: Receipt,
  insumos: Boxes,
  compras: ShoppingCart,
  plantillas: ClipboardList,
  configuracion: Settings,
  notificaciones: Bell,
  mcp: Plug,
};

export type NavItem = { href: string; label: string; icon: keyof typeof ICONS; badge?: "bandeja" | "turnos" | "expedientes" | "ajustes" | "configuracion" | "incorporacion" | "pedidos" };
export type NavGroup = { label: string; items: NavItem[] };
type Counts = { bandeja: number; turnos: number; expedientes: number; ajustes?: number; configuracion?: number; incorporacion?: number; pedidos?: number };

const POLL_MS = 10_000;
/** Evento para pedir los números del menú al instante (tras «marcar como visto», abrir un chat, etc.). */
export const BADGES_REFRESH_EVENT = "tgg:badges-refresh";
const BASE_TITLE_RE = /^\(\d+\)\s+/;

// Menú lateral con badges numéricos rojos (animación "breathe") en las secciones con algo sin
// atender. Se actualiza solo: sondea cada 20 s, al volver a la pestaña y al navegar. Si entran
// formularios o mensajes nuevos mientras estás en la Bandeja, refresca la lista.
export function SidebarNav({ groups, rail = false, brandName, stamp }: { groups: NavGroup[]; rail?: boolean; brandName: string; stamp?: number }) {
  const pathname = usePathname();
  const router = useRouter();
  const [counts, setCounts] = useState<Counts | null>(null);
  const prevBandeja = useRef<number | null>(null);
  // Secciones plegadas (se recuerdan en este navegador). En modo "riel" (menú compacto) se ven todas.
  const [foldedRaw, setFoldedRaw] = usePersistentString("tgg-nav-folded", "[]");
  const folded = (() => {
    try {
      const v = JSON.parse(foldedRaw);
      return Array.isArray(v) ? (v as string[]) : [];
    } catch {
      return [];
    }
  })();
  const allFolded = groups.length > 0 && groups.every((g) => folded.includes(g.label));
  const toggleAll = () => setFoldedRaw(allFolded ? "[]" : JSON.stringify(groups.map((g) => g.label)));
  const toggleGroup = (label: string) =>
    setFoldedRaw(JSON.stringify(folded.includes(label) ? folded.filter((l) => l !== label) : [...folded, label]));
  // Destino del clic: se resalta al instante, sin esperar a que cargue la página nueva.
  // Solo vale mientras no cambió la ruta (from === pathname): al llegar, manda la ruta real.
  const [target, setTarget] = useState<{ href: string; from: string } | null>(null);
  // Al cambiar la ruta (por el menú o por un enlace de la página) el destino optimista ya no corresponde:
  // si no se descarta, volver a una ruta anterior reactivaba un resaltado viejo.
  const [seenPath, setSeenPath] = useState(pathname);
  if (seenPath !== pathname) {
    setSeenPath(pathname);
    setTarget(null);
  }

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

  // Cada vez que el servidor vuelve a armar el panel (router.refresh o una acción con revalidatePath) llega un `stamp`
  // nuevo: los números se piden de nuevo en ese momento en vez de esperar al próximo sondeo.
  useEffect(() => {
    if (stamp !== undefined) void load();
  }, [stamp, load]);
  useEffect(() => {
    const on = () => void load();
    window.addEventListener(BADGES_REFRESH_EVENT, on);
    return () => window.removeEventListener(BADGES_REFRESH_EVENT, on);
  }, [load]);

  // Contador total en la pestaña del navegador: "(3) <nombre de la ONG>".
  const total = counts ? counts.bandeja + counts.turnos + counts.expedientes : 0;
  useEffect(() => {
    const base = document.title.replace(BASE_TITLE_RE, "") || brandName;
    document.title = total > 0 ? `(${total}) ${base}` : base;
  }, [total, pathname, brandName]);

  const d = (n: number) => ({ "--d": `${n}s` }) as React.CSSProperties;

  // Un ítem está activo si su ruta es la coincidencia más larga del pathname
  // (así /admin/finanzas no queda activo estando en /admin/finanzas/cuotas).
  const allHrefs = groups.flatMap((g) => g.items.map((i) => i.href));
  const routeHref = allHrefs
    .filter((h) => (h === "/admin" ? pathname === "/admin" : pathname === h || pathname.startsWith(`${h}/`)))
    .sort((a, b) => b.length - a.length)[0];
  const activeHref = target && target.from === pathname ? target.href : routeHref;

  let idx = 0;
  return (
    <nav aria-label="Secciones del panel" className="order-last flex w-full gap-1 overflow-x-auto pb-1 md:order-none md:mt-3 md:w-auto md:flex-col md:gap-3 md:overflow-visible md:pb-0">
      {!rail ? (
        <button
          type="button"
          onClick={toggleAll}
          style={d(0.25)}
          aria-label={allFolded ? "Desplegar todas las secciones" : "Plegar todas las secciones"}
          title={allFolded ? "Desplegar todo" : "Plegar todo"}
          className="tgg-rise -mb-1 hidden items-center gap-1.5 self-start rounded-md px-3 py-1 text-[11px] text-pub-on-night-dim transition-colors hover:bg-pub-night-2 hover:text-pub-lime focus-visible:outline-2 focus-visible:outline-pub-lime md:flex"
        >
          {allFolded ? <ChevronsUpDown className="size-3.5" aria-hidden /> : <ChevronsDownUp className="size-3.5" aria-hidden />}
          {allFolded ? "Desplegar todo" : "Plegar todo"}
        </button>
      ) : null}
      {groups.map((group, gi) => {
        const isFolded = !rail && folded.includes(group.label);
        const groupCount = group.items.reduce((sum, it) => sum + (it.badge && counts ? (counts[it.badge] ?? 0) : 0), 0);
        const hasActive = group.items.some((it) => it.href === activeHref);
        return (
          <div key={group.label} className="contents md:flex md:flex-col md:gap-1">
            {rail ? (
              gi > 0 ? <div aria-hidden className="mx-3 hidden h-px bg-pub-line-dark md:block" /> : null
            ) : (
              <button
                type="button"
                onClick={() => toggleGroup(group.label)}
                aria-expanded={!isFolded}
                style={d(0.3 + idx * 0.07)}
                className={cn(
                  "tgg-rise group/head hidden w-full items-center gap-1.5 rounded-md px-3 pt-1 text-left text-[11px] font-semibold uppercase tracking-wider transition-colors md:flex",
                  hasActive && isFolded ? "text-pub-lime" : "text-pub-on-night-dim/70 hover:text-pub-on-night",
                )}
              >
                <span className="truncate">{group.label}</span>
                {isFolded && groupCount > 0 ? (
                  <span
                    key={groupCount}
                    role="status"
                    aria-label={`${groupCount} pendientes en ${group.label}`}
                    className="tgg-badge tgg-breathe inline-flex min-w-5 items-center justify-center rounded-full bg-red-600 px-1.5 text-[11px] font-semibold normal-case leading-5 tracking-normal text-white"
                  >
                    {groupCount > 99 ? "99+" : groupCount}
                  </span>
                ) : null}
                <ChevronDown className={cn("ml-auto size-3.5 shrink-0 transition-transform duration-300", isFolded && "-rotate-90")} aria-hidden />
              </button>
            )}
            {/* Las secciones se pliegan animando la altura (solo en escritorio; en móvil se ven siempre). */}
            <div className={cn("contents md:grid md:transition-[grid-template-rows] md:duration-300 md:ease-[cubic-bezier(.22,1,.36,1)]", isFolded ? "md:grid-rows-[0fr]" : "md:grid-rows-[1fr]")}>
              <div className={cn("contents md:flex md:min-h-0 md:flex-col md:gap-1 md:overflow-hidden md:transition-opacity md:duration-200", isFolded && "md:opacity-0")} inert={isFolded}>
                {group.items.map(({ href, label, icon, badge }) => {
                  const Icon = ICONS[icon];
                  const active = href === activeHref;
                  const n = badge && counts ? (counts[badge] ?? 0) : 0;
                  const i = idx++;
                  const badgeLabel = badge === "ajustes" ? `Faltan ${n} pendientes en Ajustes` : badge === "configuracion" ? `Faltan ${n} cosas para completar tu perfil` : badge === "incorporacion" ? `${n} ${n === 1 ? "persona" : "personas"} en incorporación sin finalizar` : badge === "pedidos" ? `${n} ${n === 1 ? "pedido" : "pedidos"} con el pago por verificar` : `${n} sin atender`;
                  return (
                    <Link
                      key={href}
                      href={href}
                      data-nav-href={href}
                      onClick={() => setTarget({ href, from: pathname })}
                      style={d(0.3 + i * 0.07)}
                      aria-current={active ? "page" : undefined}
                      title={rail ? label : undefined}
                      className={cn(
                        "tgg-rise relative flex shrink-0 items-center gap-2.5 whitespace-nowrap rounded-lg px-3 py-2 text-sm transition-colors hover:bg-pub-night-2 hover:text-pub-lime",
                        rail && "md:justify-center md:gap-0 md:px-0",
                        active && "bg-pub-night-2 text-pub-lime",
                      )}
                    >
                      <Icon className="size-4 shrink-0" />
                      <span className={cn("overflow-hidden transition-opacity duration-200", rail && "md:hidden")}>{label}</span>
                      {n > 0 ? (
                        <span
                          key={n}
                          role="status"
                          aria-label={badgeLabel}
                          className={cn(
                            "tgg-badge tgg-breathe inline-flex min-w-5 items-center justify-center rounded-full bg-red-600 px-1.5 text-[11px] font-semibold leading-5 text-white",
                            rail ? "md:absolute md:right-1 md:top-0.5 md:min-w-4 md:px-1 md:text-[10px] md:leading-4" : "ml-auto",
                          )}
                        >
                          {n > 99 ? "99+" : n}
                        </span>
                      ) : null}
                    </Link>
                  );
                })}
              </div>
            </div>
          </div>
        );
      })}
    </nav>
  );
}
