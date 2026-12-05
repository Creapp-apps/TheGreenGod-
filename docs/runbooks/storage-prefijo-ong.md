# Mover los archivos de The Green God a su carpeta de ONG

Esto se hace **antes** de aplicar la migración `0031_tenant_storage.sql` en un proyecto que ya tiene archivos (producción). En local no hace falta: no hay archivos.

## Por qué

Desde la 0031, cada archivo tiene que estar dentro de la carpeta de su ONG: `<tenant_id>/<ruta de antes>`. Para The Green God, `<tenant_id>` es `00000000-0000-4000-8000-000000000001`.

Cambiar el nombre de la fila en `storage.objects` con SQL **no** mueve el archivo. El archivo quedaría roto. Por eso la 0031 no renombra filas: si encuentra archivos sin carpeta de ONG, se frena con un error. Antes hay que moverlos con la API de Storage, que sí copia el archivo y actualiza la fila.

La 0031 sí corrige las rutas guardadas en la base (`doctors.avatar_url`, `strains.image_url`, `org_documents.file_path`, `purchases.receipt_path` y el JSON `landing_media` de `business_settings`). Después agrega controles (CHECK) que exigen que esas rutas estén en la carpeta de la ONG de cada fila.

## Desde la Fase 3: `getTenantStorage` y la 0039

El servidor sube, borra y firma archivos de una ONG solo con `getTenantStorage(tenantId)` (`src/lib/tenant/storage.ts`).

- `upload` arma la ruta `<tenant_id>/<ruta>` con `tenantPath`. Rechaza una ruta que traiga otra ONG.
- `remove`, `signedUrl` y `publicUrl` exigen que la ruta ya esté en la carpeta de la ONG (`assertTenantPath`).
- También se rechazan `..`, `%`, `\`, caracteres nulos, unicode, barras de más y rutas de más de 512 caracteres.
- `signedUrl` es solo para buckets privados (`org-documents`, `finance-receipts`), con una vida de 1 a 300 s. `publicUrl` es solo para los públicos.
- Con `TENANT_DB_MODE=jwt`, usa el token `tenant_service` de la ONG. La 0039 le da permisos en `storage.objects`, pero solo dentro de la carpeta de esa ONG, y nada si la ONG está suspendida (spike `docs/superpowers/spikes/F3-S1-storage.md`).
- Con `TENANT_DB_MODE=filter`, usa la clave de servicio. En ese caso, el control de la ruta en el código es lo único que separa a las ONG.

La 0039 no mueve archivos y no necesita ventana de congelamiento: solo agrega permisos y políticas. Se revierte con el bloque `rollback-0039` de `docs/runbooks/tenancy-rollback.md`.

## Congelar las subidas (obligatorio)

Desde **antes** del paso 3 hasta **después** del paso 6, nadie puede subir ni borrar archivos.

Por qué: mientras tanto sigue andando el código viejo, que sube sin carpeta de ONG. Si alguien sube algo en ese rato:

- Si sube **después de mover y antes de migrar**, queda un archivo sin carpeta y la 0031 se frena.
- Si sube **después de migrar y antes de publicar el código nuevo**:
  - un documento o comprobante falla, porque el control nuevo rechaza su ruta;
  - una foto de médico o de genética queda guardada sin carpeta y no aparece en el sitio.
- En cualquier momento, el archivo nuevo no está en la foto de control del paso 3, así que la verificación del paso 5 no lo cubre.

Cómo congelar:

- Las subidas salen solo del panel admin: fotos de médicos, catálogo, imágenes de la portada, documentos y comprobantes. El bot y el sitio público no suben archivos.
- Avisá al equipo con la hora de inicio y de fin.
- Durante la ventana, pausá el proyecto de producción en Vercel, o publicá una versión de mantenimiento. Así nadie puede usar el panel aunque se olvide del aviso.

## Pasos

1. **Respaldo** completo de la base y del storage (ver `docs/runbooks/backup-restore.md`). Probá todo primero sobre una copia del proyecto.
2. **Congelá las subidas** (ver arriba).
3. **Foto de control:** `npx tsx mover-a-tgg.ts snapshot`. Guarda `manifiesto.json` con cada archivo, su tamaño y su hash SHA-256, y el total por bucket.
4. **Mové:** `npx tsx mover-a-tgg.ts move`. Mueve cada archivo a `<TGG>/<ruta>` con la API de Storage. Se puede correr más de una vez: lo ya movido se saltea.
5. **Verificá:** `npx tsx mover-a-tgg.ts verify`. Para cada archivo del manifiesto, baja `<TGG>/<ruta>` y compara tamaño y hash. Controla que el total de archivos por bucket sea el mismo y que no quede ninguno fuera de la carpeta de TGG. Si algo no coincide, **pará**: restaurá desde el respaldo del paso 1.
6. **Aplicá la migración `0031`** y **publicá el código** que sube con `tenantPath(...)`.
7. **Descongelá.** Revisá a mano que se vean una foto de médico, una genética, una foto de la portada, un documento y un comprobante.

## Script

Las credenciales salen de variables de entorno y nunca se guardan en el repo. El manifiesto tiene rutas internas: guardalo fuera del repo y borralo al terminar.

```ts
// SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... npx tsx mover-a-tgg.ts snapshot|move|verify
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";

const TGG = "00000000-0000-4000-8000-000000000001";
const BUCKETS = ["doctor-photos", "strain-images", "landing-media", "org-documents", "finance-receipts"];
const MANIFEST = "manifiesto.json";
const sb = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });

type Entry = { bucket: string; path: string; size: number; sha256: string };

/** Todos los archivos del bucket (recorre las carpetas). */
async function listAll(bucket: string, prefix = ""): Promise<string[]> {
  const out: string[] = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await sb.storage.from(bucket).list(prefix, { limit: 1000, offset });
    if (error) throw error;
    for (const f of data) {
      const path = prefix ? `${prefix}/${f.name}` : f.name;
      if (f.id === null) out.push(...(await listAll(bucket, path))); // es una carpeta
      else out.push(path);
    }
    if (data.length < 1000) return out;
  }
}

async function hashOf(bucket: string, path: string): Promise<{ size: number; sha256: string }> {
  const { data, error } = await sb.storage.from(bucket).download(path);
  if (error || !data) throw new Error(`${bucket}/${path}: ${error?.message}`);
  const buf = Buffer.from(await data.arrayBuffer());
  return { size: buf.length, sha256: createHash("sha256").update(buf).digest("hex") };
}

const mode = process.argv[2];

if (mode === "snapshot") {
  const entries: Entry[] = [];
  for (const bucket of BUCKETS) {
    const files = (await listAll(bucket)).filter((p) => !p.startsWith(`${TGG}/`));
    for (const path of files) entries.push({ bucket, path, ...(await hashOf(bucket, path)) });
    console.log(bucket, "archivos:", files.length);
  }
  writeFileSync(MANIFEST, JSON.stringify(entries, null, 2));
} else if (mode === "move") {
  const entries: Entry[] = JSON.parse(readFileSync(MANIFEST, "utf8"));
  for (const e of entries) {
    const { error } = await sb.storage.from(e.bucket).move(e.path, `${TGG}/${e.path}`);
    if (error && !/not.?found/i.test(error.message)) throw new Error(`${e.bucket}/${e.path}: ${error.message}`);
  }
} else if (mode === "verify") {
  const entries: Entry[] = JSON.parse(readFileSync(MANIFEST, "utf8"));
  let bad = 0;
  for (const e of entries) {
    const now = await hashOf(e.bucket, `${TGG}/${e.path}`);
    if (now.size !== e.size || now.sha256 !== e.sha256) {
      bad++;
      console.error("NO COINCIDE:", e.bucket, e.path);
    }
  }
  for (const bucket of BUCKETS) {
    const all = await listAll(bucket);
    const outside = all.filter((p) => !p.startsWith(`${TGG}/`));
    const expected = entries.filter((e) => e.bucket === bucket).length;
    const moved = all.length - outside.length;
    console.log(bucket, "esperados:", expected, "en TGG:", moved, "fuera de TGG:", outside.length);
    // "en TGG" puede ser mayor que "esperados" si ya había archivos en la carpeta de TGG antes de mover
    if (outside.length > 0 || moved < expected) bad++;
  }
  if (bad > 0) {
    console.error("Verificación FALLIDA. No apliques la migración: restaurá desde el respaldo.");
    process.exit(1);
  }
  console.log("Verificación OK: mismos archivos, mismos tamaños y mismos hashes.");
} else {
  console.error("Uso: mover-a-tgg.ts snapshot|move|verify");
  process.exit(1);
}
```
