import Link from "next/link";
import { NavLink } from "./nav-link";
import { MobileNav } from "./mobile-nav";
import { CoreMark } from "./core-mark";
import { navFromCopy } from "./nav-items";
import { getSiteCopy } from "@/lib/site-copy/public";
import { getBranding } from "@/lib/brand/branding";
import { brandIdentity } from "@/lib/brand/identity";

const focus =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pub-lime";
const navItem = `rounded-full px-3 py-2 text-sm font-medium text-pub-on-night-dim transition hover:bg-pub-night hover:text-pub-on-night ${focus}`;

export async function SiteHeader() {
  const { nav: NAV, cta: HEADER_CTA } = navFromCopy((await getSiteCopy()).v);
  const brand = brandIdentity(await getBranding());
  // Opciones repartidas a ambos lados del logo central.
  const mid = Math.ceil(NAV.length / 2);
  const LEFT = NAV.slice(0, mid);
  const RIGHT = NAV.slice(mid);
  return (
    <header className="pointer-events-none fixed inset-x-0 top-0 z-40 flex justify-center px-4 pt-3">
      {/* Móvil: barra compacta con menú desplegable. */}
      <div className="w-full max-w-md md:hidden">
        <MobileNav items={NAV} cta={HEADER_CTA} />
      </div>
      {/* Escritorio: isla dinámica: ancho al contenido, centrada; crece si se suman secciones. */}
      <nav
        aria-label="Principal"
        className="pointer-events-auto hidden max-w-full flex-wrap items-center md:flex justify-center gap-x-1 gap-y-2 rounded-2xl border border-pub-line-dark/70 bg-pub-night-2/70 px-3 py-2 shadow-lg shadow-black/30 backdrop-blur-md"
      >
        {LEFT.map((item) => (
          <NavLink key={item.href} href={item.href} className={navItem}>
            {item.label}
          </NavLink>
        ))}

        {/* Centro: núcleo de la barra (rostro oficial), sobresale del borde */}
        <CoreMark className="mx-3 -my-4 size-[4.5rem]" name={brand.name} markUrl={brand.markUrl} />

        {RIGHT.map((item) => (
          <NavLink key={item.href} href={item.href} className={navItem}>
            {item.label}
          </NavLink>
        ))}
        <Link
          href={HEADER_CTA.href}
          className={`ml-1 inline-flex min-h-10 items-center rounded-full bg-pub-lime px-5 text-sm font-semibold text-pub-night hover:brightness-95 ${focus}`}
        >
          {HEADER_CTA.label}
        </Link>
      </nav>
    </header>
  );
}
