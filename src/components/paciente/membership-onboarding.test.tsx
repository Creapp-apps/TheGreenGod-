import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { BrandIdentityProvider } from "@/components/brand/brand-identity";
import type { BrandIdentity } from "@/lib/brand/identity";

vi.mock("@/app/paciente/pedido-actions", () => ({ elegirMembresia: vi.fn(), planesPaciente: vi.fn() }));
import { MembershipOnboarding } from "./membership-onboarding";

const ong: BrandIdentity = { name: "Mi Colectivo", markUrl: null, wordmarkUrl: null };
const me = { firstName: "Ana", lastName: "Paz", dni: "1", legajo: "0007", phone: null, email: null, reprocannVence: null, membershipSlug: null, needsMembership: true };

describe("MembershipOnboarding", () => {
  const html = renderToString(
    <BrandIdentityProvider value={ong}>
      <MembershipOnboarding me={me} onDone={() => {}} />
    </BrandIdentityProvider>,
  );
  it("da la bienvenida por primera vez con el nombre de la ONG (nunca otro)", () => {
    expect(html).toContain('aria-label="Bienvenida por primera vez a tu portal de Mi Colectivo"');
    expect(html).not.toContain("MiONG");
  });
  it("explica qué se puede hacer en el portal y pide elegir una membresía", () => {
    expect(html).toContain("vas a poder consultar todos tus datos, tus pedidos");
    expect(html).toContain("cupo mensual");
    expect(html).toContain("Por favor, elegí una membresía");
  });
});
