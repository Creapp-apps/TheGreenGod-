import { randomBytes } from "node:crypto";
import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { decryptSecrets, encryptSecrets, fromPgBytea, toPgBytea } from "../crypto/integration-secrets";
import { assessExisting, confirmHost, buildTggPlan, mergePublicIdentifiers, describePlan, maskSecret, parseRunMode, redact, rotateKek, type RotationRow, type RotationStore } from "./cutover";

const LOCAL = "http://127.0.0.1:54321";
const HOSTED = "https://abc.supabase.co";
const ENV = {
  META_APP_SECRET: "app-secret-ABCDEFGH1234",
  META_VERIFY_TOKEN: "verify-token-WXYZ5678",
  META_GRAPH_TOKEN: "EAAGraphTokenLargo9876",
  WHATSAPP_PHONE_NUMBER_ID: "123456789012345",
  IG_USER_ID: "17841400000000000",
  PAGE_ID: "100000000000001",
  WHATSAPP_CHAT_NUMBER: "+54 9 11 5555-1234",
};

describe("parseRunMode", () => {
  test("sin banderas es simulacro, aun contra el hospedado", () => {
    expect(parseRunMode([], HOSTED)).toEqual({ kind: "dry" });
    expect(parseRunMode([], LOCAL)).toEqual({ kind: "dry" });
  });
  test("--yes escribe solo contra local", () => {
    expect(parseRunMode(["--yes"], LOCAL)).toEqual({ kind: "local" });
    expect(() => parseRunMode(["--yes"], HOSTED)).toThrow(/--yes-hosted/);
  });
  test("sin --i-have-a-backup contra hospedado aborta", () => {
    expect(() => parseRunMode(["--yes-hosted"], HOSTED)).toThrow(/--i-have-a-backup/);
    expect(parseRunMode(["--yes-hosted", "--i-have-a-backup"], HOSTED)).toEqual({ kind: "hosted" });
  });
  test("--yes y --yes-hosted juntos se rechazan", () => {
    expect(() => parseRunMode(["--yes", "--yes-hosted", "--i-have-a-backup"], HOSTED)).toThrow();
  });
});

describe("confirmHost", () => {
  test("devuelve el host y rechaza si no coincide con el tipeado", () => {
    expect(confirmHost(["--target-host", "abc.supabase.co"], HOSTED)).toBe("abc.supabase.co");
    expect(() => confirmHost(["--target-host", "otro.supabase.co"], HOSTED)).toThrow(/no coincide/);
    expect(() => confirmHost([], HOSTED)).toThrow(/--target-host abc\.supabase\.co/);
    expect(() => confirmHost(["--target-host"], HOSTED)).toThrow(/--target-host/);
  });
});

describe("rotateKek: error de base vs conflicto", () => {
  test("separa conflicto de versión y error de base", async () => {
    process.env.INTEGRATIONS_KEK_1 = randomBytes(32).toString("base64");
    process.env.INTEGRATIONS_KEK_CURRENT = "1";
    const e = encryptSecrets("t1", "meta", { appSecret: "x" });
    const row: RotationRow = { tenant_id: "t1", provider: "meta", secrets_encrypted: toPgBytea(e.bytes), key_version: 1 };
    process.env.INTEGRATIONS_KEK_2 = randomBytes(32).toString("base64");
    process.env.INTEGRATIONS_KEK_CURRENT = "2";
    const mk = (u: RotationStore["update"]): RotationStore => ({ listOlderThan: async () => [{ ...row }], update: u });
    expect(await rotateKek(mk(async () => false), { apply: true })).toMatchObject({ conflicts: 1, dbErrors: 0, failed: 1 });
    expect(await rotateKek(mk(async () => { throw new Error("db"); }), { apply: true })).toMatchObject({ conflicts: 0, dbErrors: 1, failed: 1 });
  });
});

describe("migrate-tgg-integration: plan", () => {
  test("arma secretos e ids; el chat se deja solo con dígitos", () => {
    const p = buildTggPlan(ENV);
    expect(p.ok).toBe(true);
    if (!p.ok) return;
    expect(p.secrets).toEqual({ appSecret: ENV.META_APP_SECRET, verifyToken: ENV.META_VERIFY_TOKEN, graphToken: ENV.META_GRAPH_TOKEN });
    expect(p.publicIdentifiers).toEqual({
      phone_number_id: ENV.WHATSAPP_PHONE_NUMBER_ID,
      ig_user_id: ENV.IG_USER_ID,
      page_id: ENV.PAGE_ID,
      chat_number: "5491155551234",
    });
  });
  test("faltan secretos: lista cuáles variables, sin valores", () => {
    const p = buildTggPlan({ META_APP_SECRET: ENV.META_APP_SECRET });
    expect(p).toEqual({ ok: false, missing: ["META_VERIFY_TOKEN", "META_GRAPH_TOKEN"] });
  });
  test("la salida nunca contiene un secreto completo", () => {
    const p = buildTggPlan(ENV);
    if (!p.ok) throw new Error("plan");
    const out = redact(describePlan(p).join("\n") + `\nvalor suelto ${ENV.META_GRAPH_TOKEN}`, Object.values(p.secrets));
    for (const s of Object.values(p.secrets)) expect(out).not.toContain(s);
    expect(out).toContain("••••1234");
    expect(maskSecret("abc")).toBe("••••");
  });
});

describe("fila existente (migrate)", () => {
  const row = { status: "connected", hasSecrets: true, publicIdentifiers: { waba_id: "999", phone_number_id: "viejo" } };
  test("mergea: conserva las claves que no trae el entorno y pisa las que trae", () => {
    expect(mergePublicIdentifiers(row.publicIdentifiers, { phone_number_id: "nuevo", page_id: "5" })).toEqual({ waba_id: "999", phone_number_id: "nuevo", page_id: "5" });
    expect(mergePublicIdentifiers(undefined, { a: "1" })).toEqual({ a: "1" });
  });
  test("sin fila: sin avisos ni freno", () => {
    expect(assessExisting(null, { force: false, applying: true })).toEqual({ warnings: [], abort: null });
  });
  test("con fila: avisa en simulacro y en apply; apply con credenciales exige --force", () => {
    const dry = assessExisting(row, { force: false, applying: false });
    expect(dry.warnings[0]).toMatch(/YA EXISTE/);
    expect(dry.abort).toBeNull();
    expect(assessExisting(row, { force: false, applying: true }).abort).toMatch(/--force/);
    expect(assessExisting(row, { force: true, applying: true }).abort).toBeNull();
    expect(assessExisting({ ...row, hasSecrets: false }, { force: false, applying: true }).abort).toBeNull();
  });
});

describe("rotateKek", () => {
  beforeEach(() => {
    process.env.INTEGRATIONS_KEK_1 = randomBytes(32).toString("base64");
    process.env.INTEGRATIONS_KEK_2 = randomBytes(32).toString("base64");
  });
  function store(rows: RotationRow[]): RotationStore & { rows: RotationRow[] } {
    return {
      rows,
      listOlderThan: async (v) => rows.filter((r) => r.key_version < v).map((r) => ({ ...r })),
      update: async (row, bytea, version) => {
        const r = rows.find((x) => x.tenant_id === row.tenant_id && x.provider === row.provider && x.key_version === row.key_version);
        if (!r) return false;
        r.secrets_encrypted = bytea;
        r.key_version = version;
        return true;
      },
    };
  }
  const seed = (tenant: string, v: number) => {
    process.env.INTEGRATIONS_KEK_CURRENT = String(v);
    const e = encryptSecrets(tenant, "meta", { appSecret: `secreto-${tenant}` });
    return { tenant_id: tenant, provider: "meta" as const, secrets_encrypted: toPgBytea(e.bytes), key_version: e.keyVersion };
  };

  test("simulacro no escribe", async () => {
    const s = store([seed("t1", 1), seed("t2", 1)]);
    const before = JSON.stringify(s.rows);
    process.env.INTEGRATIONS_KEK_CURRENT = "2";
    expect(await rotateKek(s, { apply: false })).toMatchObject({ current: 2, pending: 2, rotated: 0, failed: 0 });
    expect(JSON.stringify(s.rows)).toBe(before);
  });

  test("aplicar deja las filas en la versión nueva y descifrables", async () => {
    const s = store([seed("t1", 1), seed("t2", 1)]);
    process.env.INTEGRATIONS_KEK_CURRENT = "2";
    expect(await rotateKek(s, { apply: true })).toMatchObject({ current: 2, pending: 2, rotated: 2, failed: 0 });
    for (const r of s.rows) {
      expect(r.key_version).toBe(2);
      expect(decryptSecrets(r.tenant_id, "meta", fromPgBytea(r.secrets_encrypted), 2)).toEqual({ appSecret: `secreto-${r.tenant_id}` });
    }
    // idempotente
    expect((await rotateKek(s, { apply: true })).pending).toBe(0);
  });

  test("una fila ilegible cuenta como fallida, no frena las demás y no filtra datos", async () => {
    const bad = { ...seed("t1", 1), secrets_encrypted: "\\x00112233" };
    const s = store([bad, seed("t2", 1)]);
    process.env.INTEGRATIONS_KEK_CURRENT = "2";
    const r = await rotateKek(s, { apply: true });
    expect(r).toMatchObject({ current: 2, pending: 2, rotated: 1, failed: 1 });
    expect(s.rows.find((x) => x.tenant_id === "t2")?.key_version).toBe(2);
    expect(s.rows.find((x) => x.tenant_id === "t1")?.key_version).toBe(1);
  });
});
