# Checkpoint — MiONG multi-tenant (cierre de Fase 4 y handoff a la Fase 5)

Fecha: 2026-12-04 · Rama: `feat/miong-fase-0` · Fase 4 = `3a5f1fe` (plan) .. HEAD (`e22885f` fix visual de la Task 11; `687d45d` salida de la Task 12; `2427b2d` estado de 0043–0045 en el hospedado; más la ola de docs de la revisión final: `git log -4`). **Nada pusheado, sin PR.** La rama tiene **más de 118 commits sobre `main`** (`git rev-list --count main..HEAD`) y ninguna rama remota con estos cambios. El árbol de trabajo queda limpio.

(Hasta la Fase 1 este archivo se llamaba `CHECKPOINT-miong-fase-1.md`.)

## Cómo retomar en una sesión nueva (sin contexto)

1. Leer este archivo, `docs/superpowers/spikes/FASE-4-INFORME.md` (rulings, riesgos, diferidos por destino) y la spec `docs/superpowers/specs/2026-12-03-miong-multi-tenant-design.md` (§10 integraciones, bot y crons; §12.7 tests de webhooks y crons; §13 Fase 5; la sección final "Decisiones y estado tras la Fase 4").
2. `git status` (tiene que estar limpio) y `git log --oneline -5` en `feat/miong-fase-0`. Para correr tests locales: `pnpm db:start` y `pnpm db:reset` (el ensayo de reversa deja la base con un dataset de prueba).
3. Preguntar al usuario si ya se hizo la revisión final de la rama de la F4, que 0043–0045 ya están aplicadas al hospedado (ver `docs/runbooks/estado-hospedado.md`, sección "Fase 4") y si hay decisiones de las "abiertas" de abajo.
4. Seguir "Primeros pasos de la Fase 5".

## Dónde estamos

- **Fases 0, 1, 2, 3 y 4 cerradas en local.** La F4 (marca, tema y documentos por ONG) está implementada y con sus gates verdes; la **revisión final de rama con opus ya se hizo**: código listo para la F4, con una ola de fixes solo de docs (aplicada).
- Migraciones: 0026–0034 (F1), 0035–0037 (F2), 0038–0042 (F3) y **0043–0045 (F4)**: 0043 (permisos de `tenant_service` para dispensario, finanzas, expedientes, bandeja y convert), 0044 (`tenant_branding`), 0045 (permisos de `tenant_service` sobre `tenant_branding`).
- App de la F4: `tenant_branding` + variables CSS por pedido, metadata/favicon/imagen social por ONG, cero literales "The Green God" en `src/` (test), textos del bot/chat/guías/legales con `{{ong.name}}`, comprobante, declaración jurada y correos con la marca de la ONG, Ajustes → Marca (solo Presidente), marca MiONG en las superficies de plataforma. **Todo acceso del servidor a datos de ONG pasa por `getTenantDb`/`getTenantStorage`** (RPC con `auth.uid()` en una lista de excepción verificada por AST).
- Cifras finales (después de `pnpm db:reset`, 2026-12-04): `pnpm test:db` **26 archivos / 1140** · `pnpm test` **188 / 2239** · `pnpm e2e:f3` **48/48 en jwt y 48/48 en filter** · tsc 0 errores · lint 0 errores (15 warnings previos) · `verify-cache-headers.sh` 30/30 · `next build` real verde (3 estáticas, 54 dinámicas, bundle del navegador sin secretos ni `tenant_service`) · reversa 0045→0026 ensayada (esquema idéntico a 0025).
- **Estado del hospedado** (`sscpwtclnugkgymfalwb`): 0001–0045 aplicadas (con el drift de historial reparado y 1 objeto de storage movido antes de 0031). **0043–0045 YA están aplicadas (2026-12-04, con respaldo previo; `migration list` remota alineada hasta 0045): ver `docs/runbooks/estado-hospedado.md`, sección "Fase 4".** `tenants` = `_platform` + `the-green-god`, `platform_admins` = 0. **El código en Vercel sigue siendo el viejo** (anterior a la F3) y ya choca con el esquema (0035 y 0041).

## Qué falta antes de producción (gates de deploy de F3 y F4)

Nada de esto es código; lo hacen el controlador o el usuario (la revisión final de la F4 ya se hizo). Detalle en `FASE-3-INFORME.md` ("Bloqueos de release" y "Gates de deploy"), `FASE-4-INFORME.md` y `despliegue-fase-1.md` (secciones Fase 3 y Fase 4).

- [ ] **Desplegar la rama a Vercel**: el código viejo ya choca con el esquema nuevo (0035 cambió el email de Auth por alias; 0041 retiró el fallback de `tenant_id`). Alternativa transitoria: pausar el proyecto. **No usar el Instant Rollback** a un commit anterior a la F3.
- [ ] Correr `scripts/verify-tenant-migration.sql` contra el hospedado (`psql "$DATABASE_URL" -v ON_ERROR_STOP=1 < …`): `RESULTADO: PASS`. (0043–0045 ya están aplicadas; el código de la F4 se despliega con el resto de la rama.)
- [ ] **Dominio actual de TGG y DNS comodín, en este orden, antes de mandar tráfico de producción.** Tras desplegar, el dominio actual de TGG da 404: `classifyHost` lo trata como dominio propio y `src/lib/tenant/lookup.ts` solo lo resuelve si está en `tenant_domains` con `status = 'verified'` (`dominios.md` dice que no está cargado). Además `getTenantSiteBase` (`src/lib/platform/tenants.ts`) arma `https://the-green-god.<MIONG_ROOT_DOMAIN>` antes de mirar `SITE_URL`, así que el enlace de firma de WhatsApp de TGG apunta a ese subdominio y no funciona sin el DNS comodín. Huevo y gallina: para cargar el dominio desde Ajustes → Dominios TGG necesita sesión en un host que ya resuelva. Orden: (a) DNS comodín de `MIONG_ROOT_DOMAIN` activo y el dominio comodín agregado en Vercel; (b) cargar y verificar el dominio actual de TGG (por la UI desde `<slug>.<root>` o por SQL con respaldo previo) y marcarlo primario; (c) recién entonces mandar tráfico de producción. Mientras tanto, el proyecto de Vercel pausado o sin apuntar. Chequeo post-deploy: el enlace de firma que manda el bot de TGG apunta al host correcto y abre.
- [ ] **Verificar HS256 con `tenant_service`** contra el PostgREST hospedado antes de `TENANT_DB_MODE=jwt` (hasta entonces `filter`, decisión registrada).
- [ ] **Config de Auth a mano** (`auth-config-hospedado.md`): registro abierto desactivado, rate limits de sign-in y de verificación MFA, TOTP, Confirm email desactivado.
- [ ] **Crear el superadmin real** (hoy 0) con `scripts/create-platform-admin.ts … --yes-hosted` y registrar su TOTP en la misma sesión.
- [ ] **Variables de entorno en Vercel (Production):** `MIONG_ROOT_DOMAIN`, `PLATFORM_HOST`, `TENANT_HEADER_SECRET` (sin ella todo da 503), `TENANT_DB_MODE=filter`, `SUPABASE_JWT_SECRET` solo si `jwt`, `VERCEL_API_TOKEN`/`PROJECT_ID`/`TEAM_ID` solo Production; sin `DEV_TENANT_SLUG`; más `SITE_URL`, `RESEND_API_KEY` y `MAIL_FROM`.
- [ ] **Preview/staging con DNS real**: DNS comodín `*.miong.com.ar` y dominio de TGG; 404 rápido de un host inventado (sin timeout), `/admin` con `private, no-store` y `Vary` a través de la CDN, `scripts/verify-cache-headers.sh` contra el host real. Ojo con `next start -H 127.0.0.1` (cuelga los 404).
- [ ] **TGG sube su logo PNG o JPEG en Ajustes → Marca** tras el deploy (copias en `docs/brand/tgg/`).
- [ ] Respaldos programados (Supabase Free no tiene), ensayo sobre una copia real, `.env.local` apunta al hospedado (un `pnpm dev` sin overrides escribe ahí).
- **Ninguna segunda ONG real en un entorno compartido hasta la Fase 7** (piloto). En el hospedado: `select count(*) from tenants where id not in (…0001, …00ff)` tiene que dar 0.

## Diferidos por fase (triage tras la revisión final de la F4)

- **F5:** `getTenantSiteBase` hace 2 queries por mensaje del bot sin caché, y su rama de dominio verificado no filtra `tenants.status` (inocuo); revisar los enlaces del cron de inactividad y del webhook; credenciales de Meta por ONG y guard legado en `sendReply`/`confirmacion`/cron de inactividad.
- **F6:** `getCaja` carga todos los movimientos (pasar a suma SQL); textos por defecto sin contenido de TGG para ONG nuevas (y creación de la fila de `tenant_branding`); `performance.db` "agenda del día" flaky; de la F3: re-chequeo de TXT, throttle de "Verificar ahora", TLDs reservados, caché de 30 s, griefing de `pending`.
- **F7:** decodificar logos con `sharp`; `fixPalette` solo contra blanco y `night` rojizo con `primary` gris; snapshot de los derivados de TGG; body limit global de 12 MB (mover las subidas a un route handler); alerta para el `console.error` que tapa una 0045 faltante; cuerpo pelado de `/acceso-denegado`; `neutral-500` puede quedar bajo AA.
- **Externo o del usuario:** SVG definitivo de MiONG (P8); TGG sube su logo PNG/JPEG; revisión manual de GSAP y de Ajustes → Marca en un navegador real.

## Decisiones abiertas para el usuario

1. **¿Un solo PR o por tramos?** El usuario pidió un solo PR para toda la transformación (Fases 0 a 7). Son 118 commits y crece: conviene decidir si se abre el PR después de la F5 o de la F7. Push y PR solo con su OK explícito; el PR termina con la línea de atribución de Claude Code.
2. **SVG de MiONG (P8):** entregar los logos vectoriales para reemplazar los PNG provisorios de `public/miong/`.
3. **Modelo de app de Meta por ONG (spec §10.2 y §15):** ¿cada ONG usa su propia app de Meta o una app compartida de MiONG con tokens por ONG? El esquema soporta ambas; el producto tiene que elegir cuál ofrecer. Condiciona la UI de conexión de la F5.
4. **¿Migrar TGG a `tenant_integrations` con conmutación?** La spec lo pide para la salida de la F5 ("TGG migrada sin cortar mensajes"); confirmar la ventana y quién tiene las credenciales de Meta de TGG.
5. **Proveedor de cobro (P1)** y asesor legal (P6): abiertos desde antes; la plantilla de textos legales sigue sin revisión legal.
6. Si el usuario quiere revisar a mano la marca (Ajustes → Marca, portada con GSAP) antes de seguir: es lo que **no** se probó en el navegador real.

## Primeros pasos de la Fase 5 (integraciones, bot y crons por ONG)

**Alcance (spec §10 y §13 F5):** `tenant_integrations` cifradas (AES-256-GCM a nivel de aplicación, AAD `"<tenant_id>|<provider>"`, formato `iv(12)|tag(16)|ciphertext`, claves `INTEGRATIONS_KEK_<n>` y `key_version`), UI de conexión en Ajustes (solo muestra conectado/desconectado y los últimos 4 caracteres), webhook por ONG `POST/GET /api/webhooks/meta/[webhookKey]` con firma `x-hub-signature-256` del secreto de **esa** ONG y coincidencia del `page_id`/`phone_number_id` con sus `public_identifiers`, bot y NLU con medición de consumo por ONG (`tenant_usage_daily`), crons en fan-out aislados por ONG (try/catch y tiempo por ONG, solo ONG `active`), límites de uso. Salida: §12.7 (webhooks y crons) verde; TGG migrada a su integración en `tenant_integrations` sin cortar mensajes; variables de entorno de Meta por instalación retiradas (quedan `INTEGRATIONS_KEK`, `AI_GATEWAY_API_KEY`, `CRON_SECRET`, `RATE_LIMIT_PEPPER`).

**Diferidos que entran en la F5** (del ledger de la F3 y de la F4):
- Guard del envío legado en `sendReply`, `confirmacion.realDeps` y el cron de inactividad: hoy usan credenciales globales de TGG para cualquier `tenantId` de sesión (comentario o guard "legacy-only" hasta que lleguen las credenciales por ONG).
- Webhook y crons de Meta atados a TGG (`LEGACY_INTEGRATION_TENANT_ID`).
- Caso del cron con secret válido en el E2E (hoy solo 401 sin secret; el cron borraría borradores: hace falta un modo de prueba o una ONG de prueba) y caso del webhook firmado, que depende de `META_APP_SECRET`.
- `recordOutbound`/`runner.ts` y `meta/tenant.ts` (lee entorno al llamar vs `config.ts` en módulo).
- Los enlaces del bot ya salen de `getTenantSiteBase` por ONG (F4); revisar que el cron de inactividad y el webhook los usen igual.
- `instagram-sync` (cada minuto) escala con la cantidad de ONG: medir antes de rediseñar y documentar el límite de ONG por minuto.

**Cómo arrancar:**
1. En una sesión nueva: invocar `superpowers:writing-plans` con la spec (§10, §12.7, §13 F5), `FASE-4-INFORME.md` y este checkpoint como entrada; el plan va a `docs/superpowers/plans/2026-12-0X-miong-fase-5-integraciones-bot-crons.md`. Empezar por un relevamiento real del código (`src/lib/bot/*`, `src/lib/meta/*`, `src/app/api/webhooks/meta`, los tres crons de `src/app/api/cron/`) para que el plan salga con inventario de archivos, como hicieron los planes de la F3 y la F4.
2. Después `superpowers:subagent-driven-development`, con workspace `.superpowers/sdd/<fecha>-miong-fase-5-…/` (briefs y reportes cortos, ledger `progress.md` con una línea `Ruling:` por decisión).
3. **Política de costo vigente:** modelo opus con review completa solo en aislamiento, migraciones, `getTenantDb`, storage, auth y dominios (en la F5: el cifrado de credenciales, la migración de `tenant_integrations` y el webhook por ONG); sonnet con **una review por grupo** de tareas mecánicas; tareas de tests/docs sin review propia; **review final de rama con opus y una sola ola de fixes**. Cada tarea en primer plano, sin procesos colgados.
4. Reglas del repo: AGENTS.md avisa que este Next.js tiene cambios de ruptura: leer `node_modules/next/dist/docs/` antes de tocar APIs de rutas; textos de interfaz en es-AR; el usuario pide estilo caveman en la consola, pero **los documentos persistidos van en prosa normal**.
5. Gates por tarea: `pnpm test`, `pnpm test:db` (tarda ~5 min; `performance.db` "agenda del día" es flaky conocido del planner: repetir solo ese archivo), `pnpm exec tsc --noEmit`, `pnpm lint`, `pnpm e2e:f3` y, al cerrar la fase, `next build` con `NEXT_DIST_DIR` propio, `verify-cache-headers.sh` y el ensayo de reversa.

## Documentos clave

- Spec: `docs/superpowers/specs/2026-12-03-miong-multi-tenant-design.md` (con la sección final "Decisiones y estado tras la Fase 4")
- Planes: `docs/superpowers/plans/2026-12-03-miong-fase-1-tenancy-base.md`, `…2026-12-04-miong-fase-2-identidad.md`, `…2026-12-04-miong-fase-3-ruteo-y-tenantdb.md`, `…2026-12-04-miong-fase-4-marca-tema-documentos.md`
- Informes de salida (rulings, diferidos, bloqueos): `docs/superpowers/spikes/FASE-1-INFORME.md`, `FASE-2-INFORME.md`, `FASE-3-INFORME.md`, **`FASE-4-INFORME.md`**; spikes `F2-S1-alias.md` y `F3-S1-storage.md`
- Runbooks (`docs/runbooks/`): `despliegue-fase-1` (secciones Fase 2, Fase 3 y **Fase 4**), `tenancy-rollback` (bloques 0045..0026), `estado-hospedado` (con sección Fase 4), `auth-config-hospedado`, `dominios`, `cache-fase-3`, `e2e-fase-3` (con sección de marca), `storage-prefijo-ong`, `backup-restore`
- Verificación: `scripts/verify-tenant-migration.sql`, `scripts/verify-cache-headers.sh`, `scripts/e2e-f3.sh` (`pnpm e2e:f3`), reversa local `scripts/rollback-tenancy-rehearsal.sh`, superadmin `scripts/create-platform-admin.ts`, generador de la matriz de `tenant_service` `scripts/gen-tenant-service-trim.ts`
- Logos de TGG para subir tras el deploy: `docs/brand/tgg/`
- Workspaces SDD (**ignorados por git; se pierden con `git clean`**; el informe de cada fase está escrito para bastarse solo): `.superpowers/sdd/2026-12-03-miong-fase-1-tenancy-base/`, `…2026-12-04-miong-fase-2-identidad/`, `…2026-12-04-miong-fase-3-ruteo-y-tenantdb/`, `…2026-12-04-miong-fase-4-marca-tema-documentos/` (ledger `progress.md` con rulings y minors por tarea)
- Memoria del asistente: `miong-multitenant.md` (en `~/.claude/projects/…/memory/`)

## Bloqueos de release (resumen)

Los completos están en `FASE-3-INFORME.md` y `FASE-4-INFORME.md`. Los que más importan: 0038–0045 con el código nuevo en la misma ventana; no usar el Instant Rollback de Vercel; variables de Vercel (sin `TENANT_HEADER_SECRET` todo da 503); config de Auth a mano con rate limit de verificación MFA; no `next start -H 127.0.0.1`; DNS pendiente (TGG por dominio propio y por subdominio no se probó); logo de TGG tras el deploy; ninguna segunda ONG real antes de la F7; siguen los de las Fases 1 y 2 (backups de Supabase Free, ensayo sobre copia real, `.env.local` apunta al hospedado).

## Pendientes del usuario (fuera de esta jornada)

Required checks en GitHub, plan y backups de Supabase, dominio `miong.com.ar` y DNS comodín, DNS del dominio de TGG, token de Vercel, pasar a Pro, **logos SVG de MiONG (P8)**, **Resend (P2)**, revisión legal (P6), sitio institucional, `manifest` web.

## Fases siguientes (spec §13)

- **F5** integraciones, bot y crons por ONG (siguiente). **F6** plataforma (panel, alta de ONG con creación de la fila de `tenant_branding`, suspensión, purga). **F7** endurecimiento (diferidos menores de las Fases 1 a 4, ver los informes) y piloto con una segunda ONG real.

## Decisiones vigentes del usuario (resumen)

Solo ONG cannábicas con REPROCANN; base compartida con aislamiento estricto; roles 100% por ONG; integraciones por ONG; marca por ONG; superadmin MiONG (host privado, MFA); The Green God = ONG n.º 1; subdominio por ONG `slug.miong.com.ar`; cobro por plan mensual; Resend con SMTP propio; Supabase Free por ahora; soporte solo con habilitación de la ONG; un solo PR final. Consola en español es-AR, estilo caveman por defecto (solo en la consola, no en los documentos).
