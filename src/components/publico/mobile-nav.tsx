"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Menu, X } from "lucide-react";
import type { NavItem } from "./nav-items";
import { CoreMark } from "./core-mark";

const focus =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pub-lime";

// Menú móvil: barra compacta (logo + botón) con un panel desplegable que baja con un
// fundido suave y los ítems entrando en cascada. Cierra con Escape, clic afuera, al elegir
// una opción o al cambiar de ruta.
export function MobileNav({ items, cta }: { items: NavItem[]; cta: NavItem }) {
  const [open, setOpen] = useState(false);
  // Barra oculta al bajar y visible al subir (o arriba de todo), para no tapar el contenido.
  const [hidden, setHidden] = useState(false);
  const pathname = usePathname();
  const reduced = useReducedMotion();
  const rootRef = useRef<HTMLDivElement>(null);

  // Al navegar a otra ruta el panel se cierra.
  const [lastPath, setLastPath] = useState(pathname);
  if (lastPath !== pathname) {
    setLastPath(pathname);
    setOpen(false);
  }

  useEffect(() => {
    let last = window.scrollY;
    let raf = 0;
    const onScroll = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        const y = window.scrollY;
        const delta = y - last;
        if (y <= 80) setHidden(false);
        else if (delta > 8) {
          setHidden(true);
          setOpen(false);
        } else if (delta < -8) setHidden(false);
        if (Math.abs(delta) > 8 || y <= 80) last = y;
      });
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (raf) cancelAnimationFrame(raf);
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    const onDown = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onDown);
    };
  }, [open]);

  const ease = [0.16, 1, 0.3, 1] as const;
  const isCurrent = (href: string) =>
    href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(href + "/");

  return (
    <div
      ref={rootRef}
      className={`pointer-events-auto relative w-full transition-transform duration-300 ease-out ${
        hidden ? "-translate-y-[150%]" : "translate-y-0"
      }`}
    >
      <div className="grid grid-cols-[2.75rem_1fr_2.75rem] items-center rounded-2xl border border-pub-line-dark/70 bg-pub-night-2/80 px-2 py-2 shadow-lg shadow-black/30 backdrop-blur-md">
        <span aria-hidden="true" />
        <CoreMark className="mx-auto -my-3 size-16" />
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-controls="menu-movil"
          aria-label={open ? "Cerrar menú" : "Abrir menú"}
          className={`relative flex size-11 items-center justify-center justify-self-end rounded-xl text-pub-on-night transition-colors hover:bg-pub-night ${focus}`}
        >
          <AnimatePresence mode="wait" initial={false}>
            <motion.span
              key={open ? "x" : "m"}
              initial={reduced ? { opacity: 0 } : { opacity: 0, rotate: -80, scale: 0.6 }}
              animate={{ opacity: 1, rotate: 0, scale: 1 }}
              exit={reduced ? { opacity: 0 } : { opacity: 0, rotate: 80, scale: 0.6 }}
              transition={{ duration: 0.18 }}
              className="flex"
            >
              {open ? <X className="size-5" aria-hidden="true" /> : <Menu className="size-5" aria-hidden="true" />}
            </motion.span>
          </AnimatePresence>
        </button>
      </div>

      <AnimatePresence>
        {open && (
          <motion.div
            id="menu-movil"
            key="panel"
            initial={reduced ? { opacity: 0 } : { opacity: 0, y: -10, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reduced ? { opacity: 0 } : { opacity: 0, y: -8, scale: 0.98 }}
            transition={{ duration: 0.28, ease }}
            style={{ transformOrigin: "top center" }}
            className="absolute inset-x-0 top-full mt-2 overflow-hidden rounded-2xl border border-pub-line-dark/70 bg-pub-night-2/95 p-3 shadow-2xl shadow-black/50 backdrop-blur-xl"
          >
            <ul className="flex flex-col items-stretch gap-1 text-center">
              {items.map((item, i) => (
                <motion.li
                  key={item.href}
                  initial={reduced ? false : { opacity: 0, y: -6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: reduced ? 0 : 0.05 + i * 0.05, duration: 0.25, ease }}
                >
                  <Link
                    href={item.href}
                    onClick={() => setOpen(false)}
                    aria-current={isCurrent(item.href) ? "page" : undefined}
                    className={`block rounded-xl px-4 py-3 text-base font-medium text-pub-on-night-dim transition-colors hover:bg-pub-night hover:text-pub-on-night aria-[current=page]:bg-pub-night aria-[current=page]:text-pub-lime ${focus}`}
                  >
                    {item.label}
                  </Link>
                </motion.li>
              ))}
              <motion.li
                initial={reduced ? false : { opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: reduced ? 0 : 0.05 + items.length * 0.05, duration: 0.25, ease }}
                className="mt-1"
              >
                <Link
                  href={cta.href}
                  onClick={() => setOpen(false)}
                  className={`flex min-h-12 items-center justify-center rounded-xl bg-pub-lime px-5 text-base font-semibold text-pub-night hover:brightness-95 ${focus}`}
                >
                  {cta.label}
                </Link>
              </motion.li>
            </ul>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
