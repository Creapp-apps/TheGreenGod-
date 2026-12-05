import { beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("server-only", () => ({}));

const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const PLATFORM = "00000000-0000-4000-8000-0000000000ff";

type Item = { name: string; id: string | null };
// carpeta -> entradas (id null = carpeta)
let tree: Record<string, Item[]> = {};
const removed: string[][] = [];
const listCalls: string[] = [];
const buckets: string[] = [];
let removeError: unknown = null;

vi.mock("@/lib/platform/db", () => ({
  createPlatformClient: () => ({
    storage: {
      from: (bucket: string) => {
        buckets.push(bucket);
        return {
          list: async (folder: string, o: { limit: number; offset: number }) => {
            listCalls.push(folder);
            return { data: (tree[folder] ?? []).slice(o.offset, o.offset + o.limit), error: null };
          },
          remove: async (paths: string[]) => {
            removed.push(paths);
            return { data: null, error: removeError };
          },
          download: async (p: string) => ({ data: new Blob([`bytes:${p}`]), error: null }),
          upload: async () => ({ data: {}, error: null }),
          createSignedUrl: async () => ({ data: { signedUrl: "https://x/firmada" }, error: null }),
        };
      },
    },
  }),
}));

import { downloadObject, listPrefix, removePrefix, signExport, uploadExport } from "./storage-admin";

beforeEach(() => {
  tree = { [A]: [{ name: "a.png", id: "1" }, { name: "sub", id: null }], [`${A}/sub`]: [{ name: "b.pdf", id: "2" }] };
  removed.length = 0;
  listCalls.length = 0;
  buckets.length = 0;
  removeError = null;
});

describe("storage-admin", () => {
  test("listPrefix recorre subcarpetas y devuelve rutas completas de la ONG", async () => {
    expect(await listPrefix("org-documents", A)).toEqual([`${A}/a.png`, `${A}/sub/b.pdf`]);
  });

  test("removePrefix borra todo bajo la ONG y cuenta; repetirlo con el bucket vacío devuelve 0", async () => {
    expect(await removePrefix("finance-receipts", A)).toBe(2);
    expect(removed.flat()).toEqual([`${A}/a.png`, `${A}/sub/b.pdf`]);
    tree = {};
    expect(await removePrefix("finance-receipts", A)).toBe(0);
  });

  test("removePrefix rechaza rutas con ../ y prefijos de otra ONG", async () => {
    for (const bad of ["../x", `${A}/../${B}`, `${A}/..`, "", "not-a-uuid", `${A}/x`, PLATFORM]) {
      await expect(removePrefix("org-documents", bad)).rejects.toThrow(/storage-admin/);
    }
    // lo que devuelve Storage también se valida: una ruta con `..` o espacios no se borra
    tree = { [A]: [{ name: "..", id: "9" }] };
    await expect(removePrefix("org-documents", A)).rejects.toThrow();
    tree = { [A]: [{ name: "a/b", id: "9" }] }; // un nombre con barra produce un segmento extra: igual queda dentro de la ONG
    expect(await listPrefix("org-documents", A)).toEqual([`${A}/a/b`]);
    removed.length = 0;
    // id en mayúsculas: se rechaza (purge y export normalizan antes de llamar)
    await expect(removePrefix("org-documents", A.toUpperCase())).rejects.toThrow(/tenant inválido/);
    expect(removed).toEqual([]);
  });

  test("acepta nombres con espacios y acentos dentro de la ONG (si no, la purga quedaría trabada)", async () => {
    tree = { [A]: [{ name: "Recibo ñandú (1).pdf", id: "9" }] };
    expect(await removePrefix("org-documents", A)).toBe(1);
    expect(removed.flat()).toEqual([`${A}/Recibo ñandú (1).pdf`]);
  });

  test("pagina: una carpeta con más de 1000 entradas se lista completa", async () => {
    tree = { [A]: Array.from({ length: 2300 }, (_, i) => ({ name: `f${i}.txt`, id: String(i) })) };
    expect(await listPrefix("org-documents", A)).toHaveLength(2300);
    expect(await removePrefix("org-documents", A)).toBe(2300);
    expect(removed.every((c) => c.length <= 100)).toBe(true);
  });

  test("bucket desconocido se rechaza antes de llamar a Storage", async () => {
    await expect(removePrefix("secretos" as never, A)).rejects.toThrow(/bucket/);
    await expect(listPrefix("auth" as never, A)).rejects.toThrow(/bucket/);
    expect(buckets).toEqual([]);
  });

  test("una falla de Storage al borrar lanza (sin el mensaje original)", async () => {
    removeError = { message: "detalle interno de la ONG" };
    await expect(removePrefix("org-documents", A)).rejects.toThrow("storage-admin: remove falló");
  });

  test("downloadObject exige que la ruta sea de la ONG; uploadExport y signExport solo en platform-exports", async () => {
    expect(new TextDecoder().decode(await downloadObject("org-documents", A, `${A}/a.png`))).toBe(`bytes:${A}/a.png`);
    await expect(downloadObject("org-documents", A, `${B}/a.png`)).rejects.toThrow();
    await expect(downloadObject("org-documents", A, `${A}/../${B}/a.png`)).rejects.toThrow();
    expect(await uploadExport(A, "2026-12-05T10-00-00Z.zip", new Uint8Array([1]))).toBe(`${A}/2026-12-05T10-00-00Z.zip`);
    await expect(uploadExport(A, "../x.zip", new Uint8Array([1]))).rejects.toThrow();
    expect(await signExport(A, `${A}/x.zip`, 60)).toBe("https://x/firmada");
    await expect(signExport(A, `${B}/x.zip`, 60)).rejects.toThrow();
    expect(new Set(buckets)).toEqual(new Set(["org-documents", "platform-exports"]));
  });
});
