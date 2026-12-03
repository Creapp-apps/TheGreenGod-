import { beforeEach, describe, expect, test, vi } from "vitest";

// Rutas de storage de las acciones de subida: todas bajo la carpeta de la ONG (`<TGG>/…`, migración 0031).
const TGG = "00000000-0000-4000-8000-000000000001";
const ID = "11111111-1111-4111-8111-111111111111";
const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

type StorageOp = { client: string; bucket: string; op: string; arg: unknown };
const ops = vi.hoisted(() => [] as StorageOp[]);
const rows = vi.hoisted(() => ({ file_path: "", receipt_path: "" }));

function makeClient(client: string) {
  return {
    auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) },
    rpc: async () => ({ data: null, error: null }),
    storage: {
      from: (bucket: string) => {
        const rec = (op: string, arg: unknown) => ops.push({ client, bucket, op, arg });
        return {
          upload: async (path: string) => (rec("upload", path), { data: { path }, error: null }),
          remove: async (paths: string[]) => (rec("remove", paths), { data: [], error: null }),
          list: async (prefix: string) => (rec("list", prefix), { data: [{ name: "1-abc.webp" }], error: null }),
          createSignedUrl: async (path: string) => (rec("sign", path), { data: { signedUrl: `signed:${path}` }, error: null }),
          getPublicUrl: (path: string) => ({ data: { publicUrl: `https://x.supabase.co/storage/v1/object/public/${bucket}/${path}` } }),
        };
      },
    },
    from: (table: string) => {
      const settle = () => ({
        data:
          table === "org_documents"
            ? { file_path: rows.file_path }
            : table === "purchases"
              ? { receipt_path: rows.receipt_path }
              : table === "doctors"
                ? { id: ID, full_name: "Dra. Paz" }
                : { id: ID },
        count: 0,
        error: null,
      });
      const b: Record<string, unknown> = {};
      for (const m of ["select", "insert", "update", "delete", "upsert", "eq", "order", "limit"]) b[m] = () => b;
      b.single = async () => settle();
      b.maybeSingle = async () => settle();
      b.then = (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) => Promise.resolve(settle()).then(res, rej);
      return b;
    },
  };
}

vi.mock("@/lib/auth/roles", () => ({
  requirePermission: vi.fn(async () => ({ id: "u1", role: "presidente" })),
  requireAnyPermission: vi.fn(async () => ({ id: "u1", role: "presidente" })),
  canProfile: () => true,
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createServerClient: async () => makeClient("server") }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => makeClient("admin") }));

import { deleteDoctor, removeDoctorPhoto, uploadDoctorPhoto } from "./medicos/actions";
import { deleteStrain, removeStrainImage, uploadStrainImage } from "./catalogo/actions";
import { listLandingImages, uploadLandingImage } from "./ajustes/imagenes/actions";
import { deleteOrgDocument, getOrgDocumentUrl, uploadOrgDocument } from "./ajustes/documentos/actions";
import { createPurchase, getReceiptUrl } from "./finanzas/insumos/actions";

const webp = () => new File([new Uint8Array([1, 2, 3])], "x.webp", { type: "image/webp" });
const form = (entries: Record<string, string | Blob>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(entries)) f.append(k, v);
  return f;
};
const paths = (op: string) => ops.filter((o) => o.op === op).flatMap((o) => (Array.isArray(o.arg) ? o.arg : [o.arg])) as string[];

beforeEach(() => {
  ops.length = 0;
});

describe("rutas de storage con prefijo de ONG", () => {
  test("foto de médico: sube, borra y elimina bajo <TGG>/", async () => {
    const up = await uploadDoctorPhoto(ID, form({ photo: webp() }));
    expect(up.ok).toBe(true);
    expect(paths("upload")).toEqual([`${TGG}/${ID}.webp`]);
    expect(up.url).toContain(`/doctor-photos/${TGG}/${ID}.webp`);
    await removeDoctorPhoto(ID);
    await deleteDoctor(ID, "Dra. Paz");
    expect(paths("remove")).toEqual([`${TGG}/${ID}.webp`, `${TGG}/${ID}.webp`]);
  });

  test("imagen de genética: sube y borra bajo <TGG>/", async () => {
    const up = await uploadStrainImage(ID, form({ image: webp() }));
    expect(up.ok).toBe(true);
    expect(paths("upload")).toEqual([`${TGG}/${ID}.webp`]);
    expect(up.url).toContain(`/strain-images/${TGG}/${ID}.webp`);
    await removeStrainImage(ID);
    await deleteStrain(ID);
    expect(paths("remove")).toEqual([`${TGG}/${ID}.webp`, `${TGG}/${ID}.webp`]);
  });

  test("biblioteca de la portada: sube y lista solo la carpeta de la ONG", async () => {
    const up = await uploadLandingImage(form({ image: webp() }));
    expect(up.ok).toBe(true);
    expect(paths("upload")[0]).toMatch(new RegExp(`^${TGG}/\\d+-[0-9a-f]{8}\\.webp$`));
    const lib = await listLandingImages();
    expect(paths("list")).toEqual([TGG]);
    expect(lib[0].src).toBe(`https://x.supabase.co/storage/v1/object/public/landing-media/${TGG}/1-abc.webp`);
  });

  test("documento de la organización: se sube y se guarda con <TGG>/", async () => {
    const file = new File([new Uint8Array([1])], "estatuto.pdf", { type: "application/pdf" });
    const docKey = (await import("@/lib/org/documents")).ORG_DOC_KEYS.values().next().value as string;
    const r = await uploadOrgDocument(form({ doc_key: docKey, file }));
    expect(r.ok).toBe(true);
    expect(paths("upload")[0]).toMatch(new RegExp(`^${TGG}/${docKey}/[0-9a-f-]{36}\\.pdf$`));
  });

  test("comprobante de compra: se sube bajo <TGG>/<mes>/", async () => {
    const receipt = new File([new Uint8Array([1])], "c.pdf", { type: "application/pdf" });
    const r = await createPurchase(
      form({
        account_id: ID,
        purchased_on: "2026-11-05",
        items: JSON.stringify([{ supply_id: ID, quantity: "1", unit_price: "100" }]),
        receipt,
      }),
    );
    expect(r.ok).toBe(true);
    expect(paths("upload")[0]).toMatch(new RegExp(`^${TGG}/2026-11/[0-9a-f-]{36}\\.pdf$`));
  });
});

describe("firmar o borrar con service_role solo rutas de la propia ONG", () => {
  test("documento: firma la ruta propia", async () => {
    rows.file_path = `${TGG}/estatuto/a.pdf`;
    const r = await getOrgDocumentUrl(ID);
    expect(r.ok).toBe(true);
    expect(paths("sign")).toEqual([`${TGG}/estatuto/a.pdf`]);
  });

  test.each([["de otra ONG", `${B}/estatuto/a.pdf`], ["sin prefijo", "estatuto/a.pdf"], ["con ..", `${TGG}/../${B}/a.pdf`]])(
    "documento con ruta %s: no firma ni borra",
    async (_n, path) => {
      rows.file_path = path;
      expect((await getOrgDocumentUrl(ID)).ok).toBe(false);
      expect((await deleteOrgDocument(ID)).ok).toBe(false);
      expect(ops).toEqual([]);
    },
  );

  test("comprobante: firma la ruta propia y rechaza la de otra ONG", async () => {
    rows.receipt_path = `${TGG}/2026-11/c.pdf`;
    expect((await getReceiptUrl(ID)).ok).toBe(true);
    expect(paths("sign")).toEqual([`${TGG}/2026-11/c.pdf`]);
    ops.length = 0;
    rows.receipt_path = `${B}/2026-11/c.pdf`;
    expect((await getReceiptUrl(ID)).ok).toBe(false);
    expect(ops).toEqual([]);
  });
});
