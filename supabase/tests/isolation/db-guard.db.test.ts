import { describe, expect, test } from "vitest";
import { assertLocalTestDbUrl } from "./db";

// TEST_DATABASE_URL solo puede apuntar a una base local (misma regla que scripts/rollback-tenancy-rehearsal.sh).
// No se conecta a nada: solo valida el texto de la URL.
describe("guardia solo-local de TEST_DATABASE_URL", () => {
  test.each([
    "postgresql://postgres:postgres@127.0.0.1:54322/postgres",
    "postgresql://postgres@localhost:5432/test_db",
    "postgresql://u:p@[::1]:54322/postgres",
  ])("acepta %s", (url) => {
    expect(() => assertLocalTestDbUrl(url, {})).not.toThrow();
  });

  test.each([
    "postgresql://postgres:postgres@db.abcdefgh.supabase.co:5432/postgres",
    "postgres://postgres:postgres@127.0.0.1:54322/postgres",
    "postgresql://postgres:postgres@127.0.0.1:54322/postgres?host=db.example.com",
    "postgresql://postgres:postgres@127.0.0.1:54322/postgres?hostaddr=10.0.0.1",
    "postgresql://postgres:postgres@127.0.0.1,db.example.com:54322/postgres",
    "postgresql://postgres:postgres@localhost.evil.com:5432/postgres",
    "postgresql://postgres:postgres@LOCALHOST:5432/postgres",
    "postgresql://a@b@127.0.0.1:5432/postgres",
    "postgresql://postgres:postgres@127.0.0.1/postgres",
  ])("rechaza %s", (url) => {
    expect(() => assertLocalTestDbUrl(url, {})).toThrow(/solo local/i);
  });

  test("el override explícito permite una URL no local", () => {
    const url = "postgresql://postgres:postgres@db.example.com:5432/postgres";
    expect(() => assertLocalTestDbUrl(url, { TEST_DATABASE_ALLOW_NON_LOCAL: "yes-i-know" })).not.toThrow();
    expect(() => assertLocalTestDbUrl(url, { TEST_DATABASE_ALLOW_NON_LOCAL: "1" })).toThrow(/solo local/i);
  });
});
