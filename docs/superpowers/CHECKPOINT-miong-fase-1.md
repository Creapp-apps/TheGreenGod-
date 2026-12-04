# Checkpoint — MiONG multi-tenant (cierre de Fase 1)

Fecha: 2026-12-03 · Rama: `feat/miong-fase-0` · HEAD: `e4901d5` · 38 commits sobre `main` · árbol limpio · **nada pusheado, sin PR**.

## Dónde estamos
- Fase 0 (preparación/spikes/CI/guardia) y Fase 1 (base de tenancy) completas y revisadas (por tarea + revisión final de rama + una ronda de correcciones re-revisada).
- Migraciones 0026–0034 (core, tenant_id en 29 tablas, claves por ONG/FK compuestas, RLS restrictiva + tenant_service + anon revocado, RPC/roles por ONG, storage por prefijo, backfill de usuarios, fixes, hardening).
- Tests (según el último implementador, NO re-corridos por el controlador): `pnpm test:db` 290 · `pnpm test` 1191 · tsc 0 errores · lint 0 errores · `gaps.baseline.json` = `[]`.
- Smoke manual local 11/11 PASS (no probado: firma del form de asociación, bot real, crons, Instagram).

## Documentos clave
- Spec aprobada: `docs/superpowers/specs/2026-12-03-miong-multi-tenant-design.md`
- Plan Fase 1: `docs/superpowers/plans/2026-12-03-miong-fase-1-tenancy-base.md`
- Informe de salida (rulings, menores diferidos, bloqueos, inventario del cliente admin, smoke): `docs/superpowers/spikes/FASE-1-INFORME.md`
- Runbooks: `docs/runbooks/{despliegue-fase-1,tenancy-rollback,storage-prefijo-ong,backup-restore}.md`
- Verificación: `scripts/verify-tenant-migration.sql`; reversa local: `scripts/rollback-tenancy-rehearsal.sh`
- Workspace SDD (git-ignorado, se pierde con `git clean -fdx`): `.superpowers/sdd/2026-12-03-miong-fase-1-tenancy-base/` (ledger `progress.md`, briefs, reportes, `final-fix-report.md`).

## Siguiente paso EXACTO
1. (Opcional, recomendado) volver a correr `pnpm db:reset && pnpm test:db && pnpm test && pnpm exec tsc --noEmit` y confirmar las cifras.
2. Agregar advertencia/`.env.development.local`: **`.env.local` apunta al proyecto Supabase hospedado**; un `pnpm dev` sin overrides escribe en el hospedado.
3. Con OK del usuario: `git push -u origin feat/miong-fase-0` y abrir UN PR contra `main` (Fase 0 + Fase 1). El usuario pidió un único PR para toda la transformación multi-tenant. Terminar el PR con la línea de atribución de Claude Code.
4. Después del PR: borrar el workspace SDD solo cuando ya no haga falta (los rulings ya están en el informe).

## Bloqueos de release (no desplegar sin esto)
- **Ninguna segunda fila en `public.tenants`, en ningún estado, hasta Fase 3** (29 archivos con `createAdminClient` sin filtro de ONG; 0034 hace fallar cerrado el fallback con otra ONG no cancelada, pero `cancelled` no cuenta).
- 0029 no sale sin 0030 y 0032. Mover archivos de storage (runbook) antes de 0031. Ensayar backfill sobre copia de la BD real. Ensayar 0029 en un proyecto staging (riesgo `btree_gist` en hospedado).
- Tras 0032 las sesiones viejas ven "Acceso denegado" hasta re-login (hay botón de cerrar sesión).
- Sin verificar en hospedado: tokens HS256 para `tenant_service`, `bypassrls` de `postgres`, mover `btree_gist`; backups de Supabase Free.
- La CI de GitHub nunca corrió (rama sin pushear); required checks `app`/`db` pendientes.

## Pendientes diferidos por el usuario (fuera de esta jornada)
Required checks en GitHub, captura de plan/backups/MFA de Supabase, dominio miong.com.ar/DNS, pasar a Pro, DNS del dominio de TGG, logos SVG, Resend, revisión legal, sitio institucional.

## Fases siguientes (spec §13)
- **F2** identidad (alias de email por (persona,ONG), login por ONG, signup público, email único global, superadmin base con MFA, `refreshSession` en proxy, quitar `staff lee directorio` con tests).
- **F3** proxy por Host + `getTenantDb` (dos implementaciones), recortar `tenant_service_all` (§6.3), TTL +30 s de gracia en PostgREST.
- **F4** marca por ONG. **F5** integraciones/bot/crons por ONG. **F6** plataforma/superadmin (`asPlatform`/`platform_admin`), alta de ONG (sembrar categorías de sistema 'Cuotas de socios'/'Insumos' y cuentas por defecto). **F7** endurecimiento (índices `(tenant_id,…)`, dropear `dispensation_ticket_seq`, límites mime/tamaño de buckets, check de crecimiento del baseline en CI, backup de archivos).

## Decisiones vigentes del usuario (resumen)
Solo ONGs cannabicas con REPROCANN; BD compartida con aislamiento estricto; roles 100% por ONG; integraciones por ONG (cada una su app de Meta); marca por ONG; superadmin MiONG (host privado, MFA); The Green God = ONG #1; subdominio por ONG `slug.miong.com.ar` (ruta descartada); cobro por plan mensual; Resend con SMTP propio; Supabase Free por ahora; soporte solo con habilitación de la ONG; TGG ya tiene dominio propio (cambio DNS después). Consola en español es-AR, estilo caveman por defecto.
