"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { isAuthorizePath } from "@/lib/mcp/oauth-next";

/** Oculta el menú y los accesos del panel en la pantalla de autorización de un asistente: es una puerta, no una sección. */
export function Chrome({ children }: { children: ReactNode }) {
  return isAuthorizePath(usePathname()) ? null : <>{children}</>;
}
