import { describe, expect, test, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));
vi.mock("@/app/admin/ajustes/integraciones/actions", () => ({ saveMetaIntegration: vi.fn(), disconnectMeta: vi.fn(), rotateMetaWebhookKey: vi.fn() }));

import { IntegracionesForm, type IntegrationesInitial } from "./integraciones-form";

const base: IntegrationesInitial = {
  status: "connected",
  lastOkAt: null,
  lastErrorAt: null,
  secretHints: { appSecret: "9z8y", verifyToken: "abcd", graphToken: "1234" },
  identifiers: { phoneNumberId: "123456789", igUserId: "", pageId: "", wabaId: "", chatNumber: "5491155551234" },
  hasIntegration: true,
  webhookUrl: "https://ong-a.miong.test/api/webhooks/meta/clave123",
  usage: [{ label: "Mensajes enviados", monthTotal: 1200, limit: 5000 }],
};
const render = (i = base) => renderToStaticMarkup(<IntegracionesForm initial={i} />);

describe("IntegracionesForm", () => {
  test("no renderiza ningún secreto, solo últimos 4", () => {
    const html = render();
    expect(html).toContain("Guardado: ••••9z8y");
    expect(html).toContain("Guardado: ••••1234");
    // secreto corto: el hint ya es el placeholder, no se duplica
    expect(render({ ...base, secretHints: { appSecret: "••••" } })).toContain("Guardado: ••••\"");
    expect(html).toMatch(/type="password"/);
    // los campos de secreto nunca llevan value
    expect(html).not.toMatch(/type="password"[^>]*value="[^"]/);
    expect(html).not.toMatch(/value="[^"]*"[^>]*type="password"/);
  });

  test("muestra la URL de webhook con la clave", () => {
    expect(render()).toContain("https://ong-a.miong.test/api/webhooks/meta/clave123");
  });

  test("sin URL (aún sin credenciales) avisa y no muestra el botón de rotar", () => {
    const html = render({ ...base, status: "none", secretHints: {}, webhookUrl: null, hasIntegration: false });
    expect(html).toContain("Guardá las credenciales para que te mostremos la URL");
    expect(html).not.toContain("Generar URL nueva");
    expect(html).not.toContain("Desconectar");
  });

  test("fila guardada pero sin URL: no dice que falte guardar", () => {
    const html = render({ ...base, webhookUrl: null });
    expect(html).toContain("No pudimos armar la URL ahora");
    expect(html).not.toContain("Guardá las credenciales para que te mostremos");
  });

  test("estado con error y consumo del mes", () => {
    const html = render({ ...base, status: "error" });
    expect(html).toContain("Con error");
    expect(html).toContain("Mensajes enviados");
    expect(html).toContain("de 5.000");
  });
});
