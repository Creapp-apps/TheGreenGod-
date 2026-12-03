import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** Pantalla móvil: columna de 375–430 px, contenido a 16 px de margen, deja lugar para la barra de pestañas. */
export function MobileScreen({
  children,
  tone = "light",
  tabBar = false,
  className,
}: {
  children: ReactNode;
  tone?: "light" | "primary";
  /** Reserva el alto de la barra inferior (83 px) cuando hay <BottomTabBar />. */
  tabBar?: boolean;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "relative mx-auto flex min-h-dvh w-full max-w-[430px] flex-col font-pub-sans text-m-ink antialiased [color-scheme:light]",
        tone === "primary" ? "bg-m-primary text-white" : "bg-white",
        tabBar && "pb-[calc(83px+env(safe-area-inset-bottom))]",
        className,
      )}
    >
      {children}
    </div>
  );
}

/** Cabecera: acción a la izquierda, título centrado (30 px semibold) y acción a la derecha. */
export function PageHeader({
  title,
  left,
  right,
  onPrimary = false,
  className,
}: {
  title: string;
  left?: ReactNode;
  right?: ReactNode;
  /** Texto blanco, para cabeceras sobre fondo verde (Perfil, Calendario). */
  onPrimary?: boolean;
  className?: string;
}) {
  const side = cn("min-w-0 shrink-0 text-base font-medium", onPrimary ? "text-white" : "text-m-primary");
  return (
    <header
      className={cn(
        "grid grid-cols-[1fr_auto_1fr] items-start gap-2 px-4 pt-[max(1rem,env(safe-area-inset-top))]",
        onPrimary ? "text-white" : "text-m-ink",
        className,
      )}
    >
      <div className={cn(side, "justify-self-start pt-2")}>{left}</div>
      <h1 className="font-pub-serif text-[30px] font-semibold leading-9">{title}</h1>
      <div className={cn(side, "justify-self-end pt-2")}>{right}</div>
    </header>
  );
}

function Badge({ n }: { n?: number }) {
  if (!n) return null;
  return (
    <span className="absolute -right-1.5 -top-1.5 grid min-w-4 place-items-center rounded-full bg-red-600 px-1 text-[10px] font-semibold leading-4 text-white">
      {n > 99 ? "99+" : n}
    </span>
  );
}

/** Barra inferior de 5 pestañas. El kit las dibuja como círculos de 32 px; acá reciben ícono + etiqueta accesible. */
export function BottomTabBar({
  tabs,
  activeId,
  onSelect,
  className,
}: {
  tabs: { id: string; label: string; icon: ReactNode; href?: string; badge?: number }[];
  activeId: string;
  onSelect?: (id: string) => void;
  className?: string;
}) {
  return (
    <nav
      aria-label="Principal"
      className={cn(
        "fixed inset-x-0 bottom-0 z-40 mx-auto flex h-[calc(83px+env(safe-area-inset-bottom))] w-full max-w-[430px] items-start justify-around border-t border-m-line bg-m-bar px-2 pt-[15px] pb-[env(safe-area-inset-bottom)]",
        className,
      )}
    >
      {tabs.map((t) => {
        const active = t.id === activeId;
        const cls = cn(
          "relative grid size-8 place-items-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-m-primary [&_svg]:size-4",
          active ? "bg-m-primary text-white" : "bg-m-line/70 text-m-body",
        );
        if (t.href) {
          return (
            <Link key={t.id} href={t.href} aria-label={t.label} aria-current={active ? "page" : undefined} onClick={() => onSelect?.(t.id)} className={cls}>
              {t.icon}
              <Badge n={t.badge} />
            </Link>
          );
        }
        return (
          <button key={t.id} type="button" aria-label={t.label} aria-current={active ? "page" : undefined} onClick={() => onSelect?.(t.id)} className={cls}>
            {t.icon}
            <Badge n={t.badge} />
          </button>
        );
      })}
    </nav>
  );
}

/** Título de sección (24 px regular) con contenido debajo. */
export function Section({ title, children, className }: { title: string; children: ReactNode; className?: string }) {
  return (
    <section className={cn("px-4", className)}>
      <h2 className="font-pub-serif text-2xl leading-8">{title}</h2>
      <div className="mt-3">{children}</div>
    </section>
  );
}
