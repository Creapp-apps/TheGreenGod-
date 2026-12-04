# Checkpoint — MiONG multi-tenant (cierre de Fase 2)

Fecha: 2026-12-04 · Rama: `feat/miong-fase-0` · Commits de cierre: `bcd00b0` (tests de la Task 12), `b877ce9` (informe y checkpoint) y la ola final de correcciones de la revisión de rama (ver `git log`) · 63 commits sobre `main` · **nada pusheado, sin PR**.

(Hasta la Fase 1 este archivo se llamaba `CHECKPOINT-miong-fase-1.md`.)

## Dónde estamos

- Fases 0, 1 y 2 completas. Cada tarea tuvo su revisión; la Fase 2 cerró con los tests de la Task 12.
- Migraciones 0026–0034 (Fase 1: datos separados por ONG) y **0035–0037 (Fase 2: identidad por ONG)**:
  - 0035: `tenant_users` y alias en Auth con uuid aleatorio (los usuarios existentes pasan a alias **conservando la contraseña**; `provider_id` de identities no se toca), `platform_admins`, `password_resets`, `login_throttle`, tenant `_platform`.
  - 0036: el directorio de perfiles lo lee solo el front office.
  - 0037: `_platform` no recibe perfiles.
- App de la Fase 2: login por ONG, invitación y recuperación con enlaces propios, límite de intentos, `ajustes/roles` por ONG, superadmin con TOTP obligatorio en `/plataforma`.
- Tests (corridos al cierre, después de `pnpm db:reset`): `pnpm test:db` **19 archivos / 374** · `pnpm test` **130 / 1495** · tsc 0 errores · lint 0 errores (15 warnings previos) · `gaps.baseline.json` = `[]`.
- Reversa de 0035–0037 ensayada en local: esquema idéntico y el usuario vuelve a entrar con su email real y la misma contraseña. El ensayo completo va de 0037 a 0026.

## Documentos clave

- Spec: `docs/superpowers/specs/2026-12-03-miong-multi-tenant-design.md`
- Planes: `docs/superpowers/plans/2026-12-03-miong-fase-1-tenancy-base.md`, `docs/superpowers/plans/2026-12-04-miong-fase-2-identidad.md`
- Informes de salida (rulings, diferidos, bloqueos): `docs/superpowers/spikes/FASE-1-INFORME.md`, **`docs/superpowers/spikes/FASE-2-INFORME.md`**
- Spike del alias: `docs/superpowers/spikes/F2-S1-alias.md`
- Runbooks: `docs/runbooks/{despliegue-fase-1,tenancy-rollback,auth-config-hospedado,storage-prefijo-ong,backup-restore}.md` (el de despliegue tiene una sección "Fase 2")
- Verificación: `scripts/verify-tenant-migration.sql`; reversa local: `scripts/rollback-tenancy-rehearsal.sh`; superadmin: `scripts/create-platform-admin.ts`
- Workspaces SDD (ignorados por git, se pierden con `git clean -fdx`): `.superpowers/sdd/2026-12-03-miong-fase-1-tenancy-base/` y `.superpowers/sdd/2026-12-04-miong-fase-2-identidad/`

## Próximo paso

1. Revisión final de la rama para la Fase 2 (la hace el controlador).
2. Decidir con el usuario: ¿PR ahora (Fases 0–2) o seguir con la **Fase 3** en la misma rama? El usuario pidió **un solo PR** para toda la transformación. Push y PR solo con su OK; el PR termina con la línea de atribución de Claude Code.
3. **Fase 3:** proxy por Host, `getTenant()` firmado, dominios y subdominios, `getTenantDb` en lugar de `createAdminClient`, lint de lista blanca, auditoría de cachés. Salida: §12.5–12.7 completas. Arrastra de la Fase 2: invitación y recuperación del superadmin por el host de plataforma.
4. **PUERTA DE LA FASE 3 (antes de la segunda ONG):** `getProfile`/`getSessionProfile` tiene que comparar la ONG del JWT con la ONG resuelta del pedido y, si no coinciden, negar y hacer `signOut` local. Hoy solo lo hace el proxy; los route handlers y las Server Actions fuera de su matcher no lo tienen.

## Bloqueos de release (no desplegar sin esto)

- **0035 sale junto con el login por alias** (misma ventana, app en mantenimiento). Las sesiones abiertas no se cortan (mismo usuario y ONG en el token). **No usar el Instant Rollback de Vercel con 0035 aplicada**: el código viejo deja a todos afuera.
- **Correo (P2):** sin `RESEND_API_KEY` y `MAIL_FROM` (dominio verificado en Resend) no sale ningún mail en producción; Roles muestra el enlace para copiarlo. Falta `SITE_URL` en Vercel.
- **Config de Auth a mano** en el hospedado: signup desactivado, TOTP activado, Confirm email desactivado y Rate Limits de sign-in por IP (≤ 30 cada 5 minutos).
- En staging: confirmar que el rol de migración puede hacer `UPDATE` sobre `auth.users` y `auth.identities` (si no, la 0035 aborta).
- **`.env.local` apunta al proyecto hospedado**: un `pnpm dev` sin overrides escribe en producción.
- **Ninguna segunda fila en `public.tenants` hasta la Fase 3** (además de TGG y `_platform`).
- Supabase Free sin backups automáticos.
- Siguen los de la Fase 1: 0029 con 0030 y 0032, storage antes de 0031, ensayo sobre una copia real, verificar en el hospedado (`tenant_service`, `bypassrls`, `btree_gist`). La CI de GitHub nunca corrió (rama sin pushear).

## Pendientes del usuario (fuera de esta jornada)

Required checks en GitHub, plan y backups de Supabase, dominio miong.com.ar y DNS, pasar a Pro, DNS del dominio de TGG, logos SVG, **Resend (P2)**, revisión legal, sitio institucional.

## Fases siguientes (spec §13)

- **F3** proxy por Host + `getTenantDb`, recortar `tenant_service_all`, host de plataforma.
- **F4** marca por ONG. **F5** integraciones, bot y crons por ONG. **F6** plataforma (panel, alta de ONG, purga de `login_throttle` por cron). **F7** endurecimiento (diferidos menores de las Fases 1 y 2, ver los informes).

## Decisiones vigentes del usuario (resumen)

Solo ONG cannábicas con REPROCANN; base compartida con aislamiento estricto; roles 100% por ONG; integraciones por ONG; marca por ONG; superadmin MiONG (host privado, MFA); The Green God = ONG n.º 1; subdominio por ONG `slug.miong.com.ar`; cobro por plan mensual; Resend con SMTP propio; Supabase Free por ahora; soporte solo con habilitación de la ONG. Consola en español es-AR, estilo caveman por defecto.
