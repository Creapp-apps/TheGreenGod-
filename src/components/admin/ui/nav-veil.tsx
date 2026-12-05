"use client";

import { useLinkStatus } from "next/link";

/** Va dentro de un <Link>: mientras navega oscurece suavemente la pantalla y bloquea clics repetidos. */
export function NavVeil() {
  const { pending } = useLinkStatus();
  if (!pending) return null;
  return <span aria-hidden="true" className="tgg-veil pointer-events-auto fixed inset-0 z-40 cursor-progress" />;
}
