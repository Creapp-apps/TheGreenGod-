"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

const GROUPS = [
  {
    label: "Organización",
    items: [
      { href: "/admin/ajustes", label: "Datos legales" },
      { href: "/admin/ajustes/contacto", label: "Contacto y pie de página" },
    ],
  },
  {
    label: "Sitio web",
    items: [{ href: "/admin/ajustes/imagenes", label: "Imágenes del sitio" }],
  },
];

export function AjustesNav() {
  const pathname = usePathname();
  return (
    <nav aria-label="Ajustes" className="flex flex-col gap-4 md:sticky md:top-4 md:w-56 md:shrink-0">
      {GROUPS.map((g) => (
        <div key={g.label} className="space-y-1">
          <p className="px-3 text-[11px] font-semibold uppercase tracking-wider text-neutral-500">{g.label}</p>
          <div className="flex flex-wrap gap-1 md:flex-col">
            {g.items.map((i) => {
              const active = pathname === i.href;
              return (
                <Link
                  key={i.href}
                  href={i.href}
                  aria-current={active ? "page" : undefined}
                  className={cn("rounded-md px-3 py-1.5 text-sm", active ? "bg-neutral-900 font-medium text-white" : "text-neutral-600 hover:bg-neutral-100")}
                >
                  {i.label}
                </Link>
              );
            })}
          </div>
        </div>
      ))}
    </nav>
  );
}
