import { randomBytes } from "node:crypto";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("server-only", () => ({}));

import {
  currentKeyVersion,
  decryptSecrets,
  encryptSecrets,
  fromPgBytea,
  last4,
  reencryptSecrets,
  toPgBytea,
} from "./integration-secrets";

const T1 = "11111111-1111-4111-8111-111111111111";
const T2 = "22222222-2222-4222-8222-222222222222";
const K1 = randomBytes(32).toString("base64");
const K2 = randomBytes(32).toString("base64");
const SECRETS = { access_token: "EAAG-super-secreto-123", app_secret: "s3cr3t" };

beforeEach(() => {
  vi.stubEnv("INTEGRATIONS_KEK_1", K1);
  vi.stubEnv("INTEGRATIONS_KEK_2", K2);
  vi.stubEnv("INTEGRATIONS_KEK_CURRENT", "1");
});
afterEach(() => vi.unstubAllEnvs());

describe("integration-secrets", () => {
  test("roundtrip: decryptSecrets devuelve el mismo objeto", () => {
    const { bytes, keyVersion } = encryptSecrets(T1, "meta", SECRETS);
    expect(keyVersion).toBe(1);
    expect(bytes.length).toBeGreaterThanOrEqual(28);
    expect(decryptSecrets(T1, "meta", bytes, keyVersion)).toEqual(SECRETS);
  });

  test("AAD: descifrar con el tenantId de otra ONG lanza", () => {
    const { bytes, keyVersion } = encryptSecrets(T1, "meta", SECRETS);
    expect(() => decryptSecrets(T2, "meta", bytes, keyVersion)).toThrow();
  });

  test("AAD: descifrar con otro provider lanza", () => {
    const { bytes, keyVersion } = encryptSecrets(T1, "meta", SECRETS);
    expect(() => decryptSecrets(T1, "whatsapp", bytes, keyVersion)).toThrow();
  });

  test.each([
    ["iv", 0],
    ["tag", 12],
    ["ct", 28],
  ])("un bit alterado lanza (%s)", (_n, pos) => {
    const { bytes, keyVersion } = encryptSecrets(T1, "meta", SECRETS);
    const bad = Buffer.from(bytes);
    bad[pos] ^= 1;
    expect(() => decryptSecrets(T1, "meta", bad, keyVersion)).toThrow();
  });

  test("bytes demasiado cortos lanzan", () => {
    expect(() => decryptSecrets(T1, "meta", Buffer.alloc(10), 1)).toThrow();
  });

  test("dos cifrados del mismo valor dan bytes distintos", () => {
    const a = encryptSecrets(T1, "meta", SECRETS).bytes;
    const b = encryptSecrets(T1, "meta", SECRETS).bytes;
    expect(a.equals(b)).toBe(false);
  });

  test("rotación: reencryptSecrets pasa de versión 1 a 2 y el resultado descifra con versión 2", () => {
    const old = encryptSecrets(T1, "meta", SECRETS);
    vi.stubEnv("INTEGRATIONS_KEK_CURRENT", "2");
    const next = reencryptSecrets(T1, "meta", old.bytes, old.keyVersion);
    expect(next.keyVersion).toBe(2);
    expect(decryptSecrets(T1, "meta", next.bytes, 2)).toEqual(SECRETS);
    expect(() => decryptSecrets(T1, "meta", next.bytes, 1)).toThrow();
  });

  test("currentKeyVersion: sin CURRENT usa la mayor; sin ninguna lanza integrations_kek_missing", () => {
    vi.stubEnv("INTEGRATIONS_KEK_CURRENT", "");
    expect(currentKeyVersion()).toBe(2);
    vi.stubEnv("INTEGRATIONS_KEK_1", "");
    vi.stubEnv("INTEGRATIONS_KEK_2", "");
    expect(() => currentKeyVersion()).toThrow("integrations_kek_missing");
  });

  test("versión inexistente lanza integrations_kek_missing_<n> sin filtrar clave ni texto plano", () => {
    const { bytes } = encryptSecrets(T1, "meta", SECRETS);
    let msg = "";
    try {
      decryptSecrets(T1, "meta", bytes, 7);
    } catch (e) {
      msg = (e as Error).message;
    }
    expect(msg).toBe("integrations_kek_missing_7");
    expect(msg).not.toContain(K1);
    expect(msg).not.toContain(SECRETS.access_token);
  });

  test("KEK de largo distinto de 32 bytes lanza integrations_kek_invalid", () => {
    vi.stubEnv("INTEGRATIONS_KEK_1", randomBytes(16).toString("base64"));
    expect(() => encryptSecrets(T1, "meta", SECRETS)).toThrow("integrations_kek_invalid");
  });

  test("los errores de descifrado no contienen el texto plano ni la clave", () => {
    const { bytes, keyVersion } = encryptSecrets(T1, "meta", SECRETS);
    try {
      decryptSecrets(T2, "meta", bytes, keyVersion);
    } catch (e) {
      const m = (e as Error).message;
      expect(m).not.toContain(K1);
      expect(m).not.toContain(SECRETS.access_token);
    }
  });

  test("last4", () => {
    expect(last4("abcdefgh1234")).toBe("1234");
    expect(last4("abcdefghij1234")).toBe("1234");
    // menos de 12 caracteres: nunca se muestra parte del secreto
    for (const short of ["", "ab", "abcd", "abcde", "abcdef1234", "abcdefg1234"]) expect(last4(short)).toBe("••••");
  });

  test("KEK base64 mal formada o con otro largo lanza integrations_kek_invalid", () => {
    for (const bad of ["no-es-base64!!", K1.slice(0, -1), `${K1}AA`, K1.replace("=", ""), randomBytes(33).toString("base64")]) {
      vi.stubEnv("INTEGRATIONS_KEK_1", bad);
      expect(() => encryptSecrets(T1, "meta", SECRETS)).toThrow("integrations_kek_invalid");
    }
  });

  test("fromPgBytea rechaza hex inválido o de largo impar", () => {
    expect(() => fromPgBytea("\\xzz")).toThrow("integrations_bytea_invalid");
    expect(() => fromPgBytea("\\xabc")).toThrow("integrations_bytea_invalid");
    expect(() => fromPgBytea("abcd")).toThrow("integrations_bytea_invalid");
    expect(fromPgBytea("\\xabcd").length).toBe(2);
  });

  test("un plaintext autenticado que no es un objeto de strings se rechaza", async () => {
    const { createCipheriv } = await import("node:crypto");
    const forge = (payload: unknown) => {
      const iv = randomBytes(12);
      const c = createCipheriv("aes-256-gcm", Buffer.from(K1, "base64"), iv, { authTagLength: 16 });
      c.setAAD(Buffer.from(`${T1}|meta`));
      const ct = Buffer.concat([c.update(JSON.stringify(payload), "utf8"), c.final()]);
      return Buffer.concat([iv, c.getAuthTag(), ct]);
    };
    for (const bad of [[1, 2], { a: 1 }, "x", null, { a: { b: "c" } }]) {
      expect(() => decryptSecrets(T1, "meta", forge(bad), 1)).toThrow("integrations_decrypt_failed");
    }
    expect(decryptSecrets(T1, "meta", forge({ a: "b" }), 1)).toEqual({ a: "b" });
  });

  test("toPgBytea/fromPgBytea roundtrip", () => {
    const b = randomBytes(40);
    const s = toPgBytea(b);
    expect(s.startsWith("\\x")).toBe(true);
    expect(fromPgBytea(s).equals(b)).toBe(true);
  });
});
