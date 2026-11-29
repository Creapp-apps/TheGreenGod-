import Link from "next/link";
import Image from "next/image";
import { NavLink } from "./nav-link";
import { NAV, HEADER_CTA } from "./nav-items";

const focus =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pub-lime";

export function SiteHeader() {
  return (
    <header className="sticky top-0 z-40 border-b border-pub-line-dark bg-pub-night/95 backdrop-blur supports-[backdrop-filter]:bg-pub-night/80">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 py-3 sm:px-6">
        <Link href="/" aria-label="The Green God, inicio" className={`rounded-sm ${focus}`}>
          <Image
            src="/logo-horizontal.png"
            alt="The Green God"
            width={2720}
            height={1530}
            priority
            className="h-11 w-auto sm:h-12"
          />
        </Link>

        <nav
          aria-label="Principal"
          className="order-3 flex w-full gap-1 border-t border-pub-line-dark pt-2 md:order-none md:w-auto md:border-0 md:pt-0 md:ml-auto"
        >
          {NAV.map((item) => (
            <NavLink
              key={item.href}
              href={item.href}
              className={`rounded-md px-3 py-2 text-sm font-medium text-pub-on-night-dim hover:bg-pub-night-2 hover:text-pub-on-night ${focus}`}
            >
              {item.label}
            </NavLink>
          ))}
        </nav>

        <Link
          href={HEADER_CTA.href}
          className={`inline-flex min-h-11 items-center rounded-md bg-pub-lime px-4 text-sm font-semibold text-pub-night hover:brightness-95 ${focus}`}
        >
          {HEADER_CTA.label}
        </Link>
      </div>
    </header>
  );
}
