# Fase 0 — Informe de salida (2026-12-03)

Rama `feat/miong-fase-0`. Todo corrió contra Supabase local; no se tocó producción ni DNS.

## Criterios de salida (spec §13, Fase 0)
| Criterio | Estado | Evidencia |
|---|---|---|
| Trabajo móvil commiteado | ✔ | commits `b9eaba4`, `67d9a77` |
| Migraciones 0001–0025 aplican limpias en base vacía | ✔ | `pnpm db:reset` → 25 migraciones, 0 errores; 29 tablas en `public`; **0 migraciones necesitaron arreglo** |
| `database.types.ts` regenerado | ✔ | de 17 a 29 tablas (estaba desfasado); `tsc` y 1145 tests verdes |
| Guardia de completitud corriendo | ✔ | `pnpm test:db` 7/7; línea base de **309 brechas** |
| Guardia corriendo en CI | ◐ | `.github/workflows/ci.yml` escrito y validado como YAML; **no se ejecutó en GitHub todavía** |
| Spikes con decisión escrita | ✔ | `S1.md`…`S6.md` |
| Informe revisado por el responsable | ⏳ | este documento |

## Línea base de brechas (309)
`anon_privilege` 217 · `no_isolation_policy` 29 · `no_tenant_id` 29 · `rls_not_forced` 29 · `bucket_no_prefix_policy` 5.
Hallazgos: la RLS ya está **activada** en las 29 tablas; ninguna función `security definer` carece de `search_path`; el rol `anon` tiene privilegios sobre las tablas (valor por defecto de Supabase) → se cierra en la Fase 1.

## Decisiones de los spikes
- **S1:** el aislamiento server-side en la base **es viable** (JWT propio con rol `tenant_service` + política restrictiva): A ve solo lo suyo, insertar con otra ONG da 403, sin claim devuelve vacío. Falta confirmar el secreto de firma en el proyecto hospedado. Si no, rige el plan B obligatorio (decisión del responsable).
- **S2:** **no hace falta Custom Access Token Hook**: `app_metadata.tenant_id` ya viaja en el JWT y el usuario no puede alterarlo.
- **S3:** AES-256-GCM en la aplicación con AAD `(tenant, provider)` y rotación por versión.
- **S4:** alta de dominios por API de Vercel; verificar propiedad **y** DNS. El comodín `*.miong.com.ar` requiere confirmar nameservers/plan en el panel.
- **S5:** `proxy.ts` por `Host`, header firmado con HMAC, `getTenant()` verifica en cada Server Component y cada Server Action. Con subdominio **no hacen falta** `app/[tenant]` ni `tHref()`.
- **S6:** Free solo para desarrollo; **Pro con backups antes del primer dato real**.

## Cambios a la spec que surgen (aplicar al empezar la Fase 1)
1. §6.1: sin Custom Access Token Hook; claim nativo `app_metadata.tenant_id`.
2. §8.2/§8.3: sin segmento `app/[tenant]` ni `tHref()` (modo ruta descartado, P7).
3. §10.1: AAD y formato del cifrado fijados (S3).
4. §6.3: dos implementaciones de `getTenantDb` tras la misma interfaz hasta confirmar el hospedado.

## Rulings y límites
- `supabase/.temp` estaba **versionado** (cache del link remoto); se sacó del repo y se ignoró. Para reenlazar: `supabase link`.
- El CLI vigente (3.5.0) genera `supabase/config.jsonc`, no `config.toml`.
- Tipos regenerados sin formatear (no hay formateador en el repo): el diff es ruidoso.
- El respaldo interino **no incluye los archivos de Storage** (solo filas); pendiente.
- `actionlint` no estaba disponible: el workflow se validó con un parser YAML.

## Acciones del responsable
1. En GitHub: marcar los checks **`app`** y **`db`** como requeridos en la protección de `main`.
2. Compartir la captura del plan/backups del proyecto Supabase (S6) y confirmar si el MFA del superadmin está disponible en el plan.
3. Contratar/confirmar `miong.com.ar` y la delegación de nameservers a Vercel para el comodín (S4).
4. Decidir si se sube a Supabase Pro ahora o al primer dato real.
