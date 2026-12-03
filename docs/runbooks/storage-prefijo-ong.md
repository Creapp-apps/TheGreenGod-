# Mover los archivos de The Green God a su carpeta de ONG

Esto se hace **antes** de aplicar la migración `0031_tenant_storage.sql` en un proyecto que ya tiene archivos (producción). En local no hace falta: no hay archivos.

## Por qué

Desde la 0031, cada archivo tiene que estar dentro de la carpeta de su ONG: `<tenant_id>/<ruta de antes>`. Para The Green God, `<tenant_id>` es `00000000-0000-4000-8000-000000000001`.

Cambiar el nombre de la fila en `storage.objects` con SQL **no** mueve el archivo. El archivo quedaría roto. Por eso la 0031 no renombra filas: si encuentra archivos sin carpeta de ONG, se frena con un error. Antes hay que moverlos con la API de Storage, que sí copia el archivo y actualiza la fila.

La 0031 sí corrige las rutas guardadas en la base (`doctors.avatar_url`, `strains.image_url`, `org_documents.file_path`, `purchases.receipt_path` y el JSON `landing_media` de `business_settings`).

## Pasos

1. **Respaldo** completo de la base y del storage (ver `docs/runbooks/backup-restore.md`). Probá todo primero sobre una copia.
2. Ventana de mantenimiento: entre el paso 3 y el paso 5 las fotos y los documentos viejos no se ven.
3. Mové los archivos con la service_role. El script de abajo corre en Node; las credenciales salen de variables de entorno y nunca se guardan en el repo.
4. Aplicá la migración `0031` (deja de frenarse porque ya no quedan archivos sin carpeta de ONG).
5. Publicá el código que sube con `tenantPath(...)`.
6. Revisá: el número de archivos por bucket es el mismo de antes, y se ven una foto de médico, una genética, una foto de la portada, un documento y un comprobante.

## Script (paso 3)

```ts
// SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... npx tsx mover-a-tgg.ts
import { createClient } from "@supabase/supabase-js";

const TGG = "00000000-0000-4000-8000-000000000001";
const BUCKETS = ["doctor-photos", "strain-images", "landing-media", "org-documents", "finance-receipts"];
const sb = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });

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

for (const bucket of BUCKETS) {
  const files = (await listAll(bucket)).filter((p) => !p.startsWith(`${TGG}/`));
  console.log(bucket, "a mover:", files.length);
  for (const path of files) {
    const { error } = await sb.storage.from(bucket).move(path, `${TGG}/${path}`);
    if (error) throw new Error(`${bucket}/${path}: ${error.message}`);
  }
}
```

Se puede correr más de una vez: lo que ya está en la carpeta de TGG se saltea.
