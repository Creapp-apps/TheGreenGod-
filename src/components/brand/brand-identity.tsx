"use client";

import { createContext, useContext } from "react";
import type { BrandIdentity } from "@/lib/brand/identity";

const NEUTRAL: BrandIdentity = { name: "MiONG", markUrl: null, wordmarkUrl: null };
const Ctx = createContext<BrandIdentity>(NEUTRAL);

/** Lo arma un layout servidor con getBranding(); los Client Components lo leen con useBrandIdentity(). */
export function BrandIdentityProvider({ value, children }: { value: BrandIdentity; children: React.ReactNode }) {
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useBrandIdentity(): BrandIdentity {
  return useContext(Ctx);
}
