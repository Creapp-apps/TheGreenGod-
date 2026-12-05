"use client";

import { usePathname } from "next/navigation";
import { BookOpen, CalendarDays, Home, Leaf, MessageCircle, UserPlus } from "lucide-react";
import { DialMenu, type DialEntry } from "@/components/mobile/dial-menu";
import type { NavItem } from "./nav-items";

const ICONS = [Home, BookOpen, Leaf, CalendarDays, MessageCircle];

// Navegación móvil del sitio: sin barra superior flotante, solo la rueda selectora con la pestaña
// latiendo de forma permanente. "Asociarme" va como último ítem de la rueda. Solo se monta por
// debajo de md (ver SiteHeader).
export function MobileNav({ items, cta }: { items: NavItem[]; cta: NavItem }) {
  const pathname = usePathname();
  const isCurrent = (href: string) =>
    href === "/" ? pathname === "/" : !href.includes("#") && (pathname === href || pathname.startsWith(href + "/"));
  const entries: DialEntry[] = [
    ...items.map((item, i): DialEntry => ({ id: item.href, href: item.href, label: item.label, Icon: ICONS[i] ?? Home })),
    { id: cta.href, href: cta.href, label: cta.label, Icon: UserPlus, highlight: true },
  ];
  const activeId = [...items, cta].find((i) => isCurrent(i.href))?.href;

  return (
    <div className="pointer-events-auto">
      <DialMenu entries={entries} activeId={activeId} label="Menú del sitio" pulse="always" tone="dark" />
    </div>
  );
}
