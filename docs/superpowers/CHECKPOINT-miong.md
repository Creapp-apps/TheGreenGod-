# Checkpoint — MiONG multi-tenant (cierre de Fase 3)

Fecha: 2026-12-04 · Rama: `feat/miong-fase-0` · Fase 3 = `aeda7b5` (plan) .. `e2f3ccf` (Task 25) más el commit de salida (Task 26; ver `git log`) · **nada pusheado, sin PR**.

(Hasta la Fase 1 este archivo se llamaba `CHECKPOINT-miong-fase-1.md`.)

## Dónde estamos

- Fases 0, 1, 2 y **3 completas** en local. Cada tarea tuvo su revisión salvo las Tasks 24 y 25 (tests e infraestructura), que cubre la **revisión final de la rama (la hace el controlador)**.
- Migraciones 0026–0034 (Fase 1), 0035–0037 (Fase 2) y **0038–0042 (Fase 3)**: slugs y estado de dominios (0038), storage para `tenant_service` (0039), recorte de `tenant_service` (0040), fallback de ONG única retirado (0041), límite de intentos del TOTP (0042).
- App de la Fase 3: proxy por Host con header firmado, `getTenant()`, dominios propios y subdominios (alta y verificación desde Ajustes → Dominios), `getTenantDb` (plan A JWT / plan B filtro) y `getTenantStorage` en el servidor (salvo dispensario, finanzas salvo insumos, expedientes, bandeja y convert, que siguen con sesión + RLS hasta la migración 0043), lista blanca verificada por AST, auditoría de cachés, superadmin por su host.
- Tests (después de `pnpm db:reset`): `pnpm test:db` **24 archivos / 1049** · `pnpm test` **170 / 2072** · `pnpm e2e:f3` **34/34 en jwt y 34/34 en filter** · tsc 0 errores · lint 0 errores (15 warnings previos) · `gaps.baseline.json` = `[]`. `next build` real verde (5 rutas estáticas, 51 dinámicas, bundle del navegador sin secretos).
- Reversa de 0038–0042 ensayada en local (de 0042 a 0026): esquema idéntico a 0025.
- **Proyecto hospedado de TGG** (`sscpwtclnugkgymfalwb`): las 42 migraciones están aplicadas (hubo drift de historial y un movimiento de storage antes de la 0031: ver `docs/runbooks/estado-hospedado.md`). **El código en Vercel sigue siendo el viejo.**

## Documentos clave

- Spec: `docs/superpowers/specs/2026-12-03-miong-multi-tenant-design.md`
- Planes: `docs/superpowers/plans/2026-12-03-miong-fase-1-tenancy-base.md`, `…2026-12-04-miong-fase-2-identidad.md`, `…2026-12-04-miong-fase-3-ruteo-y-tenantdb.md`
- Informes de salida (rulings, diferidos, bloqueos): `docs/superpowers/spikes/FASE-1-INFORME.md`, `FASE-2-INFORME.md`, **`FASE-3-INFORME.md`**; spikes `F2-S1-alias.md` y `F3-S1-storage.md`
- Runbooks (`docs/runbooks/`): `despliegue-fase-1` (secciones Fase 2 y **Fase 3**), `tenancy-rollback` (bloques 0042..0026), `auth-config-hospedado`, `dominios`, `estado-hospedado`, `cache-fase-3`, `e2e-fase-3`, `storage-prefijo-ong`, `backup-restore`
- Verificación: `scripts/verify-tenant-migration.sql`, `scripts/verify-cache-headers.sh`, `scripts/e2e-f3.sh` (`pnpm e2e:f3`), reversa local `scripts/rollback-tenancy-rehearsal.sh`, superadmin `scripts/create-platform-admin.ts`
- Workspaces SDD (ignorados por git): `.superpowers/sdd/2026-12-03-miong-fase-1-tenancy-base/`, `…2026-12-04-miong-fase-2-identidad/`, `…2026-12-04-miong-fase-3-ruteo-y-tenantdb/` (ledger con rulings y minors por tarea)

## Próximo paso

1. **Revisión final de la rama de la Fase 3** (controlador, opus). Cubre T24 y T25.
2. **Pendientes del despliegue** (los hace el controlador o el usuario; ver `FASE-3-INFORME.md`, "Bloqueos de release"): verificar HS256 con `tenant_service` en el hospedado, config de Auth, crear el superadmin real, variables de Vercel, desplegar el código, DNS comodín y dominio de TGG.
3. Decidir con el usuario: ¿PR ahora (Fases 0–3) o seguir con la **Fase 4** en la misma rama? El usuario pidió **un solo PR**. Push y PR solo con su OK; el PR termina con la línea de atribución de Claude Code.
4. **Fase 4 (marca por ONG)**: `tenant_branding`, variables CSS, eliminar los literales "The Green God" (incluida la `metadata` del layout público), textos del bot/legales/guías, PDF y favicon por ONG. Puertas heredadas de la F3: `/login` y `/ui-mobile` son estáticas (si llevan marca pasan a dinámicas); dispensario, finanzas, expedientes, bandeja y convert siguen con cliente de sesión + RLS (migrarlos exige la migración 0043).

## Bloqueos de release (no desplegar sin esto)

Los completos están en `FASE-3-INFORME.md`. Los que más importan:

- **0038–0042 con el código nuevo, misma ventana.** La base hospedada ya está en 0042: hasta desplegar, la app vieja puede fallar.
- **No usar el Instant Rollback de Vercel** (0035 y 0041 aplicadas: el código viejo no entra ni inserta).
- **Variables de Vercel:** `MIONG_ROOT_DOMAIN`, `PLATFORM_HOST`, `TENANT_HEADER_SECRET` (sin ella todo 503), `TENANT_DB_MODE=filter` hasta verificar HS256, `SUPABASE_JWT_SECRET` si `jwt`, `VERCEL_API_TOKEN`/`PROJECT_ID`/`TEAM_ID` solo Production; sin `DEV_TENANT_SLUG`; más `SITE_URL`, `RESEND_API_KEY`, `MAIL_FROM`.
- **Config de Auth a mano**, con rate limit de verificación MFA (la barrera real contra la fuerza bruta del TOTP).
- **No `next start -H 127.0.0.1`.**
- **DNS pendiente:** "TGG por su dominio y por `the-green-god.miong.com.ar` en staging" no se probó (local con `*.localhost`).
- **Segunda ONG real:** bloqueo levantado en local; en el hospedado sigue hasta el despliegue (y el piloto es de la Fase 7).
- Siguen los de las Fases 1 y 2: backups de Supabase Free, ensayo sobre una copia real, `.env.local` apunta al hospedado.

## Pendientes del usuario (fuera de esta jornada)

Required checks en GitHub, plan y backups de Supabase, dominio `miong.com.ar` y DNS comodín, DNS del dominio de TGG, token de Vercel, pasar a Pro, logos SVG, **Resend (P2)**, revisión legal, sitio institucional.

## Fases siguientes (spec §13)

- **F4** marca por ONG. **F5** integraciones, bot y crons por ONG (Meta con credenciales por ONG; webhook por ONG). **F6** plataforma (panel, alta de ONG, suspensión, purga). **F7** endurecimiento (diferidos menores de las Fases 1 a 3, ver los informes) y piloto con una segunda ONG real.

## Decisiones vigentes del usuario (resumen)

Solo ONG cannábicas con REPROCANN; base compartida con aislamiento estricto; roles 100% por ONG; integraciones por ONG; marca por ONG; superadmin MiONG (host privado, MFA); The Green God = ONG n.º 1; subdominio por ONG `slug.miong.com.ar`; cobro por plan mensual; Resend con SMTP propio; Supabase Free por ahora; soporte solo con habilitación de la ONG. Consola en español es-AR, estilo caveman por defecto.
