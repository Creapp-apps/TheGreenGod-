"use client";

import Link from "next/link";
import { useState } from "react";
import { usePathname } from "next/navigation";
import { LayoutGroup, MotionConfig, motion } from "motion/react";
import { Bell, Bot, Plug, Building2, ClipboardList, DoorOpen, FolderOpen, ImageIcon, MapPin, Palette, Type, Users, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

const GROUPS: { label: string; items: { href: string; label: string; Icon: LucideIcon }[] }[] = [
  {
    label: "Organización",
    items: [
      { href: "/admin/ajustes", label: "Datos legales", Icon: Building2 },
      { href: "/admin/ajustes/documentos", label: "Documentos", Icon: FolderOpen },
      { href: "/admin/ajustes/roles", label: "Roles de la ONG", Icon: Users },
      { href: "/admin/ajustes/ingreso", label: "Ingreso al sitio", Icon: DoorOpen },
      { href: "/admin/notificaciones", label: "Notificaciones", Icon: Bell },
      { href: "/admin/mcp", label: "MCP (asistentes)", Icon: Plug },
    ],
  },
  {
    label: "Respuestas automáticas",
    items: [
      { href: "/admin/ajustes/bot", label: "Consultas del bot", Icon: Bot },
      { href: "/admin/ajustes/incorporacion", label: "Incorporación de socios", Icon: ClipboardList },
      { href: "/admin/ajustes/planes", label: "Planes de membresía", Icon: ClipboardList },
    ],
  },
  {
    label: "Personalización web",
    items: [
      { href: "/admin/ajustes/textos", label: "Textos del sitio", Icon: Type },
      { href: "/admin/ajustes/marca", label: "Marca", Icon: Palette },
      { href: "/admin/ajustes/imagenes", label: "Imágenes del sitio", Icon: ImageIcon },
      { href: "/admin/ajustes/contacto", label: "Contacto y pie de página", Icon: MapPin },
    ],
  },
];

// Qué contador alimenta el badge de cada sección y cómo se nombra lo que falta.
const BADGES: Record<string, { key: "documentos" | "marca" | "bot" | "incorporacion" | "legal" | "contacto" | "planes"; noun: string }> = {
  "/admin/ajustes": { key: "legal", noun: "datos legales obligatorios" },
  "/admin/ajustes/contacto": { key: "contacto", noun: "datos de contacto obligatorios" },
  "/admin/ajustes/documentos": { key: "documentos", noun: "documentos" },
  "/admin/ajustes/marca": { key: "marca", noun: "elementos de marca" },
  "/admin/ajustes/bot": { key: "bot", noun: "datos obligatorios del bot" },
  "/admin/ajustes/incorporacion": { key: "incorporacion", noun: "montos obligatorios de incorporación" },
  "/admin/ajustes/planes": { key: "planes", noun: "planes de membresía sin cuota (obligatorios)" },
};

// Pastilla verde que se desliza entre secciones (mismo resorte que el resto del panel).
const PILL = { type: "spring", stiffness: 520, damping: 40, mass: 0.8 } as const;

export function AjustesNav({
  missingDocs = 0,
  missingBrand = 0,
  missingBot = 0,
  missingIncorporacion = 0,
  missingLegal = 0,
  missingContacto = 0,
  missingPlanes = 0,
}: {
  missingDocs?: number;
  missingBrand?: number;
  missingBot?: number;
  missingIncorporacion?: number;
  missingLegal?: number;
  missingContacto?: number;
  missingPlanes?: number;
}) {
  const pathname = usePathname();
  // Resalta el destino al instante (hasta que la ruta cambia).
  const [target, setTarget] = useState<{ href: string; from: string } | null>(null);
  const current = target && target.from === pathname ? target.href : pathname;

  let idx = 0;
  return (
    <MotionConfig reducedMotion="user">
      <LayoutGroup id="ajustes-nav">
        <nav
          aria-label="Ajustes"
          className="tgg-slide-x flex flex-col gap-4 rounded-xl border border-neutral-200 bg-white p-2 md:sticky md:top-4 md:w-64 md:shrink-0 md:self-start"
        >
          {GROUPS.map((g) => (
            <div key={g.label} className="space-y-1">
              <p className="px-3 pt-1 text-[11px] font-semibold uppercase tracking-wider text-neutral-500">{g.label}</p>
              <div className="flex flex-wrap gap-1 md:flex-col">
                {g.items.map(({ href, label, Icon }) => {
                  const active = current === href;
                  const i = idx++;
                  return (
                    <Link
                      key={href}
                      href={href}
                      aria-current={active ? "page" : undefined}
                      onClick={() => setTarget({ href, from: pathname })}
                      style={{ "--d": `${0.15 + i * 0.07}s` } as React.CSSProperties}
                      className={cn(
                        "tgg-rise group relative flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm transition-colors duration-200",
                        "focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-emerald-600",
                        active ? "font-medium text-white" : "text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900",
                      )}
                    >
                      {active ? (
                        <motion.span layoutId="ajustes-pill" aria-hidden="true" className="absolute inset-0 rounded-lg bg-neutral-900 shadow-sm" transition={PILL} />
                      ) : null}
                      <Icon className="relative size-4 shrink-0 transition-transform duration-200 group-hover:scale-110" aria-hidden />
                      <span className="relative">{label}</span>
                      {(() => {
                        const pending = BADGES[href];
                        const n = pending ? { documentos: missingDocs, marca: missingBrand, bot: missingBot, incorporacion: missingIncorporacion, legal: missingLegal, contacto: missingContacto, planes: missingPlanes }[pending.key] : 0;
                        if (!pending || n <= 0) return null;
                        return (
                          <span
                            role="status"
                            aria-label={`Faltan ${n} ${pending.noun}`}
                            className="tgg-breathe relative ml-auto inline-flex min-w-5 items-center justify-center rounded-full bg-red-600 px-1.5 text-[11px] font-semibold leading-5 text-white"
                          >
                            {n}
                          </span>
                        );
                      })()}
                    </Link>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>
      </LayoutGroup>
    </MotionConfig>
  );
}
