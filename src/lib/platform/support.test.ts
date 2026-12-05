import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("server-only", () => ({}));

const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const PLATFORM = "00000000-0000-4000-8000-0000000000ff";
const owner = { id: "11111111-1111-4111-8111-111111111111", role: "owner" as const };
const support = { id: "22222222-2222-4222-8222-222222222222", role: "support" as const };
const readonly = { id: "33333333-3333-4333-8333-333333333333", role: "readonly" as const };

type Row = Record<string, unknown>;
const tables: Record<string, Row[]> = {};
let seq = 0;

// Fake mínimo del cliente de plataforma: filas en memoria y el subconjunto del builder que usa support.ts.
function from(table: string) {
  const st = { op: "select", payload: undefined as Row | undefined, filters: [] as Array<(r: Row) => boolean>, head: false, returning: false, onConflict: "" };
  const rows = () => (tables[table] ??= []);
  const run = (single: "none" | "maybe" | "one") => {
    const hit = rows().filter((r) => st.filters.every((f) => f(r)));
    if (st.op === "insert") {
      const row = { id: `00000000-0000-4000-8000-${String(++seq).padStart(12, "0")}`, revoked_at: null, ...st.payload };
      rows().push(row);
      return { data: single === "none" ? [row] : row, error: null };
    }
    if (st.op === "update") {
      for (const r of hit) Object.assign(r, st.payload);
      return { data: hit, error: null };
    }
    if (st.op === "upsert") {
      const key = st.onConflict;
      const cur = rows().find((r) => r[key] === st.payload![key]);
      if (cur) Object.assign(cur, st.payload);
      else rows().push({ ...st.payload });
      return { data: null, error: null };
    }
    if (st.head) return { data: null, error: null, count: hit.length };
    if (single === "none") return { data: hit, error: null };
    return { data: hit[0] ?? null, error: null };
  };
  const b: Record<string, unknown> = {
    select: (_c?: string, o?: { head?: boolean }) => ((st.head = !!o?.head), b),
    eq: (c: string, v: unknown) => (st.filters.push((r) => r[c] === v), b),
    is: (c: string, v: unknown) => (st.filters.push((r) => r[c] === v), b),
    gt: (c: string, v: string) => (st.filters.push((r) => String(r[c]) > v), b),
    order: () => b,
    limit: () => b,
    insert: (p: Row) => ((st.op = "insert"), (st.payload = p), b),
    update: (p: Row) => ((st.op = "update"), (st.payload = p), b),
    upsert: (p: Row, o: { onConflict: string }) => ((st.op = "upsert"), (st.payload = p), (st.onConflict = o.onConflict), b),
    maybeSingle: () => Promise.resolve(run("maybe")),
    single: () => Promise.resolve(run("one")),
    then: (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => Promise.resolve(run("none")).then(res, rej),
  };
  return b;
}
vi.mock("@/lib/platform/db", () => ({ createPlatformClient: () => ({ from }) }));
// el fake de la auditoría escribe en platform_audit_log (support.ts consulta si ya auditó este minuto)
const recordAudit = vi.fn(async (...a: unknown[]) => {
  const e = a[0] as { action: string; tenantId?: string; meta?: { grant_id?: string } };
  (tables.platform_audit_log ??= []).push({ action: e.action, tenant_id: e.tenantId, "meta->>grant_id": e.meta?.grant_id, at: new Date().toISOString() });
});
vi.mock("./audit", () => ({ recordAudit: (...a: unknown[]) => recordAudit(...a), assertAuditReasonSafe: () => {} }));
vi.mock("./alerts", () => ({ listAlerts: vi.fn(async () => [{ kind: "auth.ban_sync", severity: "critical", count: 2, meta: { secreto: "x" }, tenantId: A, id: 1 }]) }));
vi.mock("./admin", () => ({
  getTenantDetail: vi.fn(async (id: string) => ({
    id,
    slug: "mi-ong",
    name: "Nombre de la ONG",
    status: "active",
    plan: { id: "p", name: "Piloto" },
    usage: [{ metric: "messages_in", monthTotal: 3, limit: null }],
    purgeAfter: null,
    statusReason: "motivo interno",
    createdAt: "2030-01-01",
    domains: [{ hostname: "x.test" }],
    limits: { messagesMonth: 10, nluMonth: null, hardBlock: false },
  })),
}));

import { DIAGNOSTICS_KEYS, getSupportDiagnostics, isSupportEnabled, listSupportGrants, requestSupportGrant, revokeSupportGrant, setSupportEnabled, SUPPORT_COUNT_TABLES } from "./support";

const PRES = "44444444-4444-4444-8444-444444444444";
const enable = (t: string, on = true) => setSupportEnabled(t, on, PRES);
const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString();

beforeEach(() => {
  for (const k of Object.keys(tables)) delete tables[k];
  tables.tenants = [{ id: A }, { id: B }];
  recordAudit.mockClear();
});

describe("habilitación y pedido de acceso", () => {
  test("sin habilitación de la ONG no se crea grant", async () => {
    await expect(requestSupportGrant(owner, A, "ayuda con la integración", 15)).rejects.toMatchObject({ code: "support_disabled" });
    expect(tables.support_access_grants ?? []).toHaveLength(0);
    await enable(A);
    await expect(requestSupportGrant(owner, A, "ayuda con la integración", 15)).resolves.toMatchObject({ grantId: expect.any(String) });
    // habilitar A no habilita B
    await expect(requestSupportGrant(owner, B, "ayuda con la integración", 15)).rejects.toMatchObject({ code: "support_disabled" });
  });

  test("readonly no puede pedir grant; support y owner sí", async () => {
    await enable(A);
    await expect(requestSupportGrant(readonly, A, "ayuda con la integración", 15)).rejects.toThrow("forbidden");
    await expect(requestSupportGrant(support, A, "ayuda con la integración", 15)).resolves.toBeTruthy();
    await expect(requestSupportGrant(owner, A, "ayuda con la integración", 15)).resolves.toBeTruthy();
  });

  test("minutes > 60, no entero o motivo corto: error y nada creado", async () => {
    await enable(A);
    for (const m of [61, 0, -5, 1.5, Number.NaN]) await expect(requestSupportGrant(owner, A, "ayuda con la integración", m)).rejects.toMatchObject({ code: "minutes_invalid" });
    await expect(requestSupportGrant(owner, A, "corto", 30)).rejects.toMatchObject({ code: "reason_invalid" });
    await expect(requestSupportGrant(owner, PLATFORM, "ayuda con la integración", 30)).rejects.toMatchObject({ code: "tenant_not_found" });
    expect(tables.support_access_grants ?? []).toHaveLength(0);
    await expect(requestSupportGrant(owner, A, "ayuda con la integración", 60)).resolves.toBeTruthy();
  });

  test("audita el pedido con el motivo y sin datos personales en el meta", async () => {
    await enable(A);
    const { grantId } = await requestSupportGrant(owner, A, "ayuda con la integración", 20);
    expect(recordAudit).toHaveBeenLastCalledWith(expect.objectContaining({ action: "support.grant.request", tenantId: A, reason: "ayuda con la integración", meta: { grant_id: grantId, minutes: 20 } }));
  });

  test("deshabilitar revoca los grants vigentes", async () => {
    await enable(A);
    const { grantId } = await requestSupportGrant(owner, A, "ayuda con la integración", 30);
    await enable(B);
    const other = await requestSupportGrant(owner, B, "ayuda con la integración", 30);
    await enable(A, false);
    expect(await isSupportEnabled(A)).toBe(false);
    expect((await listSupportGrants(A)).find((g) => g.id === grantId)).toMatchObject({ active: false });
    expect(tables.support_access_grants.find((g) => g.id === other.grantId)!.revoked_at).toBeNull();
  });
});

describe("diagnóstico", () => {
  const grantFor = async (tenant: string, actor = owner) => {
    await enable(tenant);
    return (await requestSupportGrant(actor, tenant, "ayuda con la integración", 30)).grantId;
  };
  beforeEach(() => {
    tables.tenant_integrations = [{ tenant_id: A, provider: "meta", status: "connected", secrets_encrypted: "SECRETO", webhook_key: "WK" }];
    tables.tenant_users = [{ tenant_id: A, auth_user_id: "u1", login_email: "pres@ong.test", disabled_at: null, phone: "+54911" }];
    tables.profiles = [{ tenant_id: A, id: "u1", role: "presidente", full_name: "Nombre Persona" }];
    for (const t of SUPPORT_COUNT_TABLES) tables[t] = [{ tenant_id: A, first_name: "Socio", dni: "123", body: "mensaje" }];
  });

  const reads = () => recordAudit.mock.calls.filter((c) => (c[0] as { action: string }).action === "support.diagnostics.read");

  test("entra con grant vigente y refrescar dos veces en un minuto audita una sola vez", async () => {
    const g = await grantFor(A);
    recordAudit.mockClear();
    await getSupportDiagnostics(owner, A, g);
    await getSupportDiagnostics(owner, A, g);
    expect(reads()).toHaveLength(1);
  });

  test("pasado el minuto vuelve a auditar; otro grant audita aparte", async () => {
    const g = await grantFor(A);
    recordAudit.mockClear();
    await getSupportDiagnostics(owner, A, g);
    for (const r of tables.platform_audit_log) r.at = new Date(Date.now() - 61_000).toISOString();
    await getSupportDiagnostics(owner, A, g);
    expect(reads()).toHaveLength(2);
    const g2 = await grantFor(A);
    await getSupportDiagnostics(owner, A, g2);
    expect(reads()).toHaveLength(3);
  });

  test("con auditoría caída no devuelve datos", async () => {
    const g = await grantFor(A);
    recordAudit.mockRejectedValueOnce(new Error("audit_failed"));
    await expect(getSupportDiagnostics(owner, A, g)).rejects.toThrow("audit_failed");
  });

  test("grant vencido o revocado no entra", async () => {
    const g = await grantFor(A);
    tables.support_access_grants.find((r) => r.id === g)!.expires_at = ago(1);
    await expect(getSupportDiagnostics(owner, A, g)).rejects.toMatchObject({ code: "grant_invalid" });
    const g2 = await grantFor(A);
    await revokeSupportGrant({ kind: "ong", userId: PRES }, A, g2);
    await expect(getSupportDiagnostics(owner, A, g2)).rejects.toMatchObject({ code: "grant_invalid" });
    expect(recordAudit.mock.calls.some((c) => (c[0] as { action: string }).action === "support.diagnostics.read")).toBe(false);
  });

  test("el grant de la ONG A no sirve para B, ni el de otro superadmin", async () => {
    const g = await grantFor(A);
    await enable(B);
    await expect(getSupportDiagnostics(owner, B, g)).rejects.toMatchObject({ code: "grant_invalid" });
    await expect(getSupportDiagnostics(support, A, g)).rejects.toMatchObject({ code: "grant_invalid" });
    await expect(getSupportDiagnostics(owner, A, "no-es-uuid")).rejects.toMatchObject({ code: "grant_invalid" });
  });

  test("readonly no lee el diagnóstico", async () => {
    const g = await grantFor(A);
    await expect(getSupportDiagnostics(readonly, A, g)).rejects.toThrow("forbidden");
  });

  test("el diagnóstico no contiene columnas de socios, pacientes ni mensajes (claves estructurales)", async () => {
    const g = await grantFor(A);
    const d = await getSupportDiagnostics(owner, A, g);
    const keys = new Set<string>();
    const walk = (v: unknown) => {
      if (Array.isArray(v)) v.forEach(walk);
      else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) (keys.add(k), walk(x));
    };
    walk(d);
    expect([...keys].filter((k) => !DIAGNOSTICS_KEYS.includes(k))).toEqual([]);
    expect(JSON.stringify(d)).not.toMatch(/Socio|"123"|mensaje|SECRETO|WK|Nombre Persona|\+54911|motivo interno|x\.test|secreto/);
    // los conteos son solo números por tabla
    expect(d.counts).toHaveLength(SUPPORT_COUNT_TABLES.length);
    for (const c of d.counts) expect(Object.keys(c).sort()).toEqual(["count", "table"]);
    expect(d.users).toEqual([{ email: "pres@ong.test", role: "presidente", disabled: false }]);
  });

  test("las claves permitidas no incluyen nada de negocio", () => {
    expect(DIAGNOSTICS_KEYS.filter((k) => /^(members?|socios?|patients?|pacientes?|messages?|mensajes?|dni|phone|telefono|first_name|full_name|body|text|content)$/i.test(k))).toEqual([]);
  });
});

describe("accesos de la ONG", () => {
  test("el Presidente de A ve solo los grants de A", async () => {
    await enable(A);
    await enable(B);
    await requestSupportGrant(owner, A, "ayuda con la integración", 30);
    await requestSupportGrant(owner, B, "ayuda de la otra ONG", 30);
    const mine = await listSupportGrants(A);
    expect(mine).toHaveLength(1);
    expect(mine[0].reason).toBe("ayuda con la integración");
  });

  test("revocar un grant de otra ONG falla igual que uno inexistente", async () => {
    await enable(B);
    const { grantId } = await requestSupportGrant(owner, B, "ayuda de la otra ONG", 30);
    await expect(revokeSupportGrant({ kind: "ong", userId: PRES }, A, grantId)).rejects.toMatchObject({ code: "grant_invalid" });
    await expect(revokeSupportGrant({ kind: "ong", userId: PRES }, A, "00000000-0000-4000-8000-00000000ffff")).rejects.toMatchObject({ code: "grant_invalid" });
    expect(tables.support_access_grants[0].revoked_at).toBeNull();
    await expect(revokeSupportGrant({ kind: "platform", actor: readonly }, B, grantId)).rejects.toThrow("forbidden");
    await expect(revokeSupportGrant({ kind: "platform", actor: support }, B, grantId)).resolves.toBeUndefined();
  });
});
