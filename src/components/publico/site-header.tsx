import Link from "next/link";
import { BrandMark } from "./brand-mark";
import { NavLink } from "./nav-link";

const NAV = [
  { href: "/", label: "Inicio" },
  { href: "/tramitar-reprocann", label: "Tramitar" },
  { href: "/turnos", label: "Turnos" },
];

const focus =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pub-green-700";

export function SiteHeader() {
  return (
    <header className="border-b border-pub-line bg-pub-paper">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 py-3 sm:px-6">
        <Link href="/" aria-label="The Green God, inicio" className={`rounded-sm ${focus}`}>
          <BrandMark className="h-8" />
        </Link>

        <nav
          aria-label="Principal"
          className="order-3 flex w-full gap-1 border-t border-pub-line pt-2 md:order-none md:w-auto md:border-0 md:pt-0 md:ml-auto"
        >
          {NAV.map((item) => (
            <NavLink
              key={item.href}
              href={item.href}
              className={`rounded-md px-3 py-2 text-sm font-medium text-pub-muted hover:bg-pub-mist hover:text-pub-green-800 ${focus}`}
            >
              {item.label}
            </NavLink>
          ))}
        </nav>

        <Link
          href="/tramitar-reprocann"
          className={`inline-flex min-h-11 items-center rounded-md bg-pub-green-700 px-4 text-sm font-semibold text-white hover:bg-pub-green-800 ${focus}`}
        >
          Iniciar trámite
        </Link>
      </div>
    </header>
  );
}
