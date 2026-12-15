"use client";

import { usePathname } from "next/navigation";
import {
  Boxes, CalendarDays, FileCheck, Inbox, LayoutDashboard, Leaf, LogOut, Package, Receipt,
  Bell, Plug, Settings, ShoppingBag, ShoppingCart, Stethoscope, Users, Wallet, type LucideIcon,
} from "lucide-react";
import { useEffect, useState } from "react";
import { DialMenu, type DialEntry } from "@/components/mobile/dial-menu";
import type { NavGroup } from "@/components/admin/sidebar-nav";

const ICONS: Record<string, LucideIcon> = {
  panorama: LayoutDashboard, bandeja: Inbox, socios: Users, medicos: Stethoscope, turnos: CalendarDays,
  expedientes: FileCheck, ajustes: Settings, dispensario: Package, catalogo: Leaf, caja: Wallet,
  cuotas: Receipt, insumos: Boxes, compras: ShoppingCart, pedidos: ShoppingBag, notificaciones: Bell, mcp: Plug,
};
type Counts = { bandeja: number; turnos: number; expedientes: number; documentos?: number };

// Menú del panel en el celular: la rueda selectora con las secciones del rol y los contadores.
// En escritorio sigue el menú lateral de siempre. La pestaña late hasta que se abre por primera vez.
export function AdminDial({ groups, email, signOut }: { groups: NavGroup[]; email: string | null; signOut: () => Promise<void> }) {
  const pathname = usePathname();
  const [counts, setCounts] = useState<Counts | null>(null);

  useEffect(() => {
    let alive = true;
    fetch("/api/admin/badges", { cache: "no-store" })
      .then((r) => (r.ok ? (r.json() as Promise<Counts>) : null))
      .then((c) => alive && c && setCounts(c))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [pathname]);

  const badgeOf = (b?: string) => (b && counts ? ((counts as Record<string, number | undefined>)[b] ?? 0) : 0);
  const links = groups.flatMap((g) => g.items);
  const entries: DialEntry[] = [
    ...links.map((i): DialEntry => ({ id: i.href, href: i.href, label: i.label, Icon: ICONS[i.icon] ?? LayoutDashboard, badge: badgeOf(i.badge) })),
    { id: "signout", label: "Cerrar sesión", Icon: LogOut, action: signOut },
  ];
  const activeId = links
    .map((l) => l.href)
    .filter((h) => (h === "/admin" ? pathname === "/admin" : pathname === h || pathname.startsWith(`${h}/`)))
    .sort((a, b) => b.length - a.length)[0];

  return <DialMenu entries={entries} activeId={activeId} label="Menú del panel" subtitle={email} pulse="welcome" />;
}
