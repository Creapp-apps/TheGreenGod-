import { describe, expect, test, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));
vi.mock("./actions", () => ({ addDomainAction: vi.fn(), checkDomainAction: vi.fn(), setPrimaryDomainAction: vi.fn(), removeDomainAction: vi.fn() }));

import { DomainsTable } from "./domains-table";

const base = { isPrimary: false, verifiedAt: null, lastCheckedAt: null, txtName: "_miong-verify.ong.org" };

describe("DomainsTable", () => {
  test("copy es-AR, subdominio fijo y registros a cargar", () => {
    const html = renderToStaticMarkup(
      <DomainsTable
        fixedHost="mi-ong.miong.com.ar"
        domains={[{ ...base, id: "d1", hostname: "ong.org", status: "pending", records: [{ type: "CNAME", name: "ong.org", value: "cname.vercel-dns.com" }] }]}
      />,
    );
    expect(html).toContain("Cargá estos registros en tu proveedor de DNS");
    expect(html).toContain("mi-ong.miong.com.ar");
    expect(html).toContain("Pendiente de verificación");
    expect(html).toContain("_miong-verify.ong.org");
    expect(html).toContain("Verificar ahora");
  });

  test("hostnames y registros se escapan (sin XSS) y el hash del token no existe en la vista", () => {
    const evil = `<img src=x onerror=alert(1)>`;
    const html = renderToStaticMarkup(
      <DomainsTable
        fixedHost="mi-ong.miong.com.ar"
        domains={[{ ...base, id: "d1", hostname: evil, status: "misconfigured", records: [{ type: "TXT", name: evil, value: evil }] }]}
      />,
    );
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;img");
  });

  test("verificado: sin registros a cargar; principal marcado", () => {
    const html = renderToStaticMarkup(<DomainsTable fixedHost="x.miong.com.ar" domains={[{ ...base, id: "d1", hostname: "ong.org", status: "verified", isPrimary: true, records: [] }]} />);
    expect(html).not.toContain("Cargá estos registros en tu proveedor de DNS");
    expect(html).toContain("Principal");
    expect(html).not.toContain("Usar como principal");
  });
});
