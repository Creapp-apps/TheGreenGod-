# Spike F3-S1: ¿la API de Storage acepta el JWT `tenant_service`?

Fecha: 2026-12-04. Stack: Supabase local (`storage-api v1.103.0`). Task 9 de la Fase 3.

## Pregunta

`getTenantDb` en modo `jwt` firma un JWT HS256 de 30 s con `role = tenant_service` y `tenant_id` (spike S1).
¿La API de Storage adopta ese rol para correr las políticas de `storage.objects`, igual que PostgREST?
Si la respuesta es sí, `getTenantStorage` puede usar ese token en modo `jwt` y la base aísla también el storage.

## Resultado: **viable**

La API de Storage hace `SET ROLE` al rol del JWT. Con permisos y una política por prefijo para `tenant_service`,
la ONG A opera solo dentro de `<A>/…`. La ONG B y las ONG suspendidas quedan afuera.

| Prueba (token `tenant_service` de A, bucket `org-documents`) | Sin permisos (0031) | Con permisos + política por prefijo |
|---|---|---|
| subir `<A>/spike/x.txt` | 400 `permission denied for schema storage` | **200** |
| bajar / listar / firmar lo propio | 400 `permission denied for schema storage` | **200** |
| subir bajo `<B>/…` | — | 400 `new row violates row-level security policy` |
| bajar / firmar `<B>/…` (sembrado con service_role) | — | 400 `Object not found` |
| listar `<B>/…` | — | 200 `[]` |
| borrar `<B>/…` | — | 200 `[]` y el objeto de B **sigue** |
| `move` / `copy` de lo propio hacia `<B>/…` | — | 400 RLS |
| `move` dentro de `<A>/…`, `upsert`, firmar con TTL 1 s | — | 200 |
| token de B con B **suspendida** sube bajo `<B>/…` | — | 400 RLS (`current_tenant_id()` da null) |

En `landing-media` (bucket **público**) A puede **bajar** un objeto de B por `object/authenticated/…`. Es lo
mismo que pasa con cualquier rol: en un bucket público la lectura no pasa por la RLS (trade-off ya documentado en
0031 y en `storage.db.test.ts`). Subir, listar, firmar y borrar en B siguen rechazados.

No hace falta `select` sobre `storage.buckets`: se probó sin ese permiso y todo anduvo igual.
Así `tenant_service` no puede listar buckets.

## Permisos mínimos que se probaron

```sql
grant usage on schema storage to tenant_service;
grant select, insert, update, delete on storage.objects to tenant_service;
create policy spike_tenant_service_prefix on storage.objects for all to tenant_service
  using ((storage.foldername(name))[1] = (select public.current_tenant_id())::text and name !~ '(^|/)\.{0,2}(/|$)')
  with check ((storage.foldername(name))[1] = (select public.current_tenant_id())::text and name !~ '(^|/)\.{0,2}(/|$)');
```

## Comandos

```bash
# credenciales del stack local
eval "$(pnpm exec supabase status -o env | grep -E '^(API_URL|ANON_KEY|JWT_SECRET|SERVICE_ROLE_KEY)=' | sed 's/^/export /')"
# ONG B de prueba
docker exec -i supabase_db_The_Green_God psql -U postgres -c \
  "insert into public.tenants (id, slug, name, status) values ('00000000-0000-4000-8000-0000000000b2','spike-b','Spike B','active')"
# 1) sin permisos: todo da 'permission denied for schema storage'
node spike.mjs
# 2) con los permisos de arriba
docker exec -i supabase_db_The_Green_God psql -U postgres < spike-grant.sql
node spike.mjs 00000000-0000-4000-8000-0000000000b2
# 3) B suspendida, upsert, move, copy y firma de 1 s
docker exec -i supabase_db_The_Green_God psql -U postgres -c "update public.tenants set status='suspended', suspended_at=now() where id='00000000-0000-4000-8000-0000000000b2'"
node spike2.mjs
# limpieza
pnpm db:reset
```

`spike.mjs` y `spike2.mjs` firman el token igual que `signTenantServiceToken` (HS256, `iat`, `exp = iat + 30`,
`role`, `tenant_id`) y llaman a `/storage/v1/object/...` con `apikey: <anon>` y `Authorization: Bearer <token>`.

## Decisión

- Migración **0039** (`0039_tenant_service_storage.sql`): los permisos de arriba, una política **restrictiva** por
  prefijo para `tenant_service` (igual que `storage_tenant_prefix` de `authenticated`) y una **permisiva** por
  bucket (los 5 buckets por nombre, para que la guardia `bucket_no_prefix_policy` lo vea).
- `getTenantStorage` en modo `jwt` usa el token `tenant_service`; en modo `filter` usa la clave de servicio.
  En **los dos** modos el código exige el prefijo de la ONG en cada operación (`tenantPath` / `assertTenantPath`)
  antes de llamar a Storage. Así cambiar de modo no cambia qué rutas se aceptan.
