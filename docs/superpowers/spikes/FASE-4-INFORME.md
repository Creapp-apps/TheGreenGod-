# Fase 4 — Informe de salida (2026-12-04)

Rama `feat/miong-fase-0` (la misma de las Fases 0 a 3: un solo PR final). Base de la fase: `3a5f1fe` (plan de la F4, sobre `11a4742`, que es la F3 cerrada con su ola de fixes); implementación de `ac52211` (Task 1) a `e22885f` (fix visual de la Task 11), 17 commits, más el commit de salida (Task 12, `687d45d`), el de estado del hospedado (`2427b2d`) y la ola de docs de la revisión final (rango `3a5f1fe..HEAD`). Todo el código corrió contra Supabase local. **No se hizo push ni hay PR.** Las migraciones 0043–0045 **ya están aplicadas** al proyecto hospedado de TGG (2026-12-04, con respaldo previo). Estado hospedado F4: ver `docs/runbooks/estado-hospedado.md`. La revisión final de rama con opus se hizo: código listo, con una ola de fixes solo de docs.

Este informe está pensado para bastarse solo: los ledgers de trabajo (`.superpowers/sdd/…`) están ignorados por git y se pierden con un `git clean`.

## En una línea

Cada ONG tiene **su marca** (`tenant_branding`: nombre visible, lema, 11 colores, 4 imágenes) que se lee por pedido y se inyecta como variables CSS, metadata, favicon e imagen social; **ningún literal "The Green God" queda en `src/`** (lo verifica un test); los textos del bot, el chat, las guías, la portada y los legales usan `{{ong.name}}` y los datos de la ONG; el comprobante, la declaración jurada y los correos salen con la marca de la ONG; Ajustes → Marca permite editarla con validación de contraste; las superficies de plataforma llevan la marca MiONG. Además, la F4 migra dispensario, finanzas, expedientes, bandeja y convert a `getTenantDb` (migración 0043), con lo que **todo acceso del servidor a datos de ONG pasa ya por `getTenantDb`/`getTenantStorage`** (las RPC con `auth.uid()` siguen con el cliente de sesión, en una lista de excepción verificada por AST).

## Qué se hizo, por tarea

| Tarea | Commit(s) | Qué quedó |
|---|---|---|
| T1 | `ac52211`, `b966017` | Migración 0043 (matriz de `tenant_service` regenerada, solo suma: `case_events:select`, `dispensations:insert,update`, `finance_categories:select`, `finance_movements:insert`). Los 5 módulos pasan a `getTenantDb` con el permiso de rol chequeado **antes** de tocar la base; `SESSION_RPC_EXCEPTIONS` (`create_case`, `advance_case`, `requeue_reminders`, `finance_transfer`, `finance_register_member_payment`). `session-client-scan.test.ts` (el cliente de sesión solo puede hacer `.rpc` de la lista). `guard.ts` exige `USING` y `WITH CHECK` exactos. Arnés con roles no Presidente (`ROLE_DENIAL_CASES`, 21 casos). Regla `db["from"]` prohibida. Review opus: aprobada, 1 Important (faltaban tests de camino feliz) corregido en `b966017` |
| T2 | `c0c4e86` | `src/lib/brand/palette.ts`: `BrandPalette`/`PaletteKey`, contraste WCAG, `fixPalette` (corrección automática), `derivePalette` (paleta completa desde 1–2 colores), `BASE_PALETTE` neutra |
| T3 | `67caf8b` | Migraciones 0044 y 0045 (abajo), `branding.ts` (`getBranding`, `getBrandingForTenant`, `saveBranding`), `assets.ts` (`uploadBrandAsset`), `TenantStorage.upload` con `cacheControl`. Review opus: aprobada, 0 Critical/Important |
| T4 | `6155a5c` | Variables CSS por pedido (`BrandStyle`) en el layout público y el admin |
| T5 | `7a57c47` | `generateMetadata`, favicon e imagen social por ONG; `/login` pasa a dinámica |
| T6 | `6bb13de`, `c061e76`, `33920d1` | Nombre y logos de la ONG en toda la UI (contexto `BrandIdentityProvider`); test de cero literales (`no-literals`) con lista de pendientes que T7/T8 vaciaron; 4 PNG de TGG movidos a `docs/brand/tgg/`. Review de grupo B: 1 Important (`SITE_URL` literal de TGG llegaba a los enlaces del bot) → 2 rondas de fixes (`getTenantSiteBase` falla cerrado; el entorno solo sirve a TGG legado o a dev/test) |
| T7 | `75de2d7` | Textos del bot, chat, guías, portada y legales con `{{ong.name}}` y datos de la ONG (`ong-fill.ts` puro, `ong-text.ts` de servidor) |
| T8 | `6f77bd4`, `647e2e5`, `135582c`, `d593289` | Comprobante, declaración jurada y correos con la marca de la ONG (`fetchLogoBytes` valida origen, ruta propia, sin redirecciones, 3 s, 512 KB, firma PNG/JPEG); test de PDF de dos ONG. Review de grupo C: 1 Important (PNG con IHDR de 30000×30000 en ≤ 512 KB → OOM al incrustar) → tope de 4096 px / 4 MP al subir y al incrustar; más nombre largo en el comprobante, `fromName` sin `@` y marca neutra si falla la lectura. Re-review sonnet: aprobada |
| T9 | `2df8602` | Ajustes → Marca (editor con contraste en vivo, subida de logos, derivación). Permiso nuevo `marca` (solo Presidente), `requirePermission` antes de `saveBranding`/`uploadBrandAsset`, `tenantId` solo de la sesión, `bodySizeLimit` de Server Actions a 12 MB; los correos pasan a `Branding.displayName` |
| T10 | `17f8dcb` | Marca MiONG (PNG provisorios en `public/miong/`) en login, MFA, recuperación e invitación del superadmin |
| T11 | `7b412c6`, `e22885f` | E2E de marca A/B (`brand.e2e.ts`, `cache-ab`, `routing`): 48/48 en jwt y en filter; revisión visual con capturas a 1280 y 375 px de ONG de paletas distintas; fix de 6 hallazgos |
| T12 | este commit | Gates, este informe, checkpoint con handoff, runbooks, estado hospedado, sección final de la spec |

Revisiones: T1 y T3 con review opus completa; grupos A (T2+T4) y D (T9+T10) aprobados por sonnet; B y C con "Needs fixes" corregidos (B en 2 rondas, C en 1 con re-review); T11 y T12 sin review propia (política de costo); review final de rama con opus: hecha (código listo, ola de docs aplicada).

## Migraciones nuevas (0043–0045)

| Migración | Qué hace | Reversa | Estado en hospedado |
|---|---|---|---|
| 0043 `tenant_service_modules` | Regeneración completa e idempotente de la matriz de `tenant_service` (borra todas las políticas `tenant_service_*`, revoca todo y vuelve a dar según `tenant-service-grants.0043.json`): suma lo que necesitan dispensario, finanzas, expedientes, bandeja y convert | `rollback-0043` (revertir el código primero) | **Aplicada en hospedado 2026-12-04** (ver `docs/runbooks/estado-hospedado.md`) |
| 0044 `tenant_branding` | Tabla 1:1 por ONG (`pk tenant_id`): `display_name` ≤ 80, `tagline` ≤ 160, 11 colores con CHECK `^#[0-9a-f]{6}$`, 4 rutas de imagen con CHECK `^<tenant_id>/brand/…` (sin `..`, sin otra ONG). RLS forzada, restrictiva `tenant_isolation`, triggers `forbid_tenant_change` y `touch_updated_at`; `authenticated` select/insert/update solo con `is_admin()`; sin DELETE; fila de TGG con la paleta histórica de `globals.css` | `rollback-0044` (borra la tabla; los logos en Storage quedan) | aplicada 2026-12-04 |
| 0045 `tenant_service_branding` | Regeneración de la matriz de `tenant_service` incluyendo `tenant_branding` (lo genera `scripts/gen-tenant-service-trim.ts`) | `rollback-0045` (revertir el código primero) | aplicada 2026-12-04 |

Orden respecto del código: las tres **ya están aplicadas** en el hospedado (solo suman una tabla y permisos, así que el código de la F3 sigue andando); en un entorno nuevo van juntas y en ese orden (`despliegue-fase-1.md`, "Fase 4"). El código F4 sin 0044/0045 muestra la marca base y no puede guardar; las migraciones sin el código dejan módulos que siguen andando (solo suman permisos y una tabla), pero conviene no separarlas.

## Módulos nuevos o cambiados

| Módulo | Qué hace |
|---|---|
| `src/lib/brand/` | `palette.ts` (contraste, corrección, derivación, `BASE_PALETTE` con `primary #0a8562` y `accent #12b981`), `css.ts` (variables), `branding.ts`, `assets.ts` (subida y validación de logos), `getBrandingForDocument` (PDF y correos) |
| Logos | Solo PNG, WebP y JPEG (por firma de bytes, el tipo declarado tiene que coincidir); **sin SVG**; 1 a 512 000 bytes; tope de 4096 px de lado y 4 megapíxeles; ruta `<tenant>/brand/<kind>-<uuid>.<ext>` armada en el servidor; bucket `landing-media`, `upsert: false`, `cacheControl 31536000` |
| `src/lib/bot/ong-fill.ts`, `ong-text.ts` | Placeholder `{{ong.name}}` y datos de contacto; los desconocidos quedan visibles sin lanzar; `{{` dentro de un valor se neutraliza |
| `getTenantSiteBase` | Base de enlaces del bot por ONG; falla cerrado (el entorno solo para TGG legado o dev/test) |
| Ajustes → Marca | Editor con contraste en vivo, derivación, subida/quitar de logos; solo Presidente (permiso `marca`) |
| Plataforma | Marca MiONG fija (`MIONG_BRAND`) en login, MFA, recuperación e invitación; PNG provisorios en `public/miong/` |
| Pruebas | `no-literals.test.ts` (cero literales), `session-client-scan.test.ts`, `branding.db.test.ts`, `app-happy.db.test.ts`, `app-idor.db.test.ts` con roles, `tests/e2e/brand.e2e.ts` |

## Criterios de salida (spec §13, Fase 4)

| Criterio | Estado | Evidencia |
|---|---|---|
| `tenant_branding` y variables CSS inyectadas por pedido | ✔ | T3, T4; `branding.db.test.ts` (17), `css.test.ts` |
| Validación de contraste, corrección y derivación | ✔ | T2 (`palette.test.ts`) y T9 (editor con aviso en vivo y `fixPalette` al guardar) |
| **Test de cero literales "The Green God" en `src/`** | ✔ | `no-literals.test.ts` (T6); la lista `NO_LITERAL_PENDING` la vaciaron T7 y T8. No escanea `.md`/`.json`/`public/`/`e2e`; las clases CSS y claves `tgg-*` y `tgg_*` quedan fuera de la regex (aceptado) |
| Textos del bot, legales y guías parametrizados | ✔ | T7 (`ong-fill`, `ong-text`, tests de render con dos ONG) |
| **PDF de dos ONG sin mezcla** | ✔ | T8 (`pdf` tests con dos ONG; logo de una ONG no aparece en el de otra) |
| **Correos sin mezcla** | ✔ | T8 (`fromName`, `displayName`, asunto por ONG) y T9 (los mails usan `Branding.displayName`) |
| **Caché sin mezcla** | ✔ | T11 (`cache-ab.e2e.ts`: pedidos A/B/A/B alternados sin mezcla de marca); `scripts/verify-cache-headers.sh` 30/30 |
| Favicon / imagen social / metadata por ONG | ✔ | T5; favicon probado con `next start` (los `icons` de `generateMetadata` pisan al del layout raíz; no hay `app/favicon.ico`) |
| Marca MiONG en superficies de plataforma | ✔ con PNG provisorios | T10; el SVG definitivo (P8) sigue pendiente |
| Tablero de edición de marca en Ajustes | ✔ | T9; permiso, IDOR (path de A enviado a B, no Presidente, ONG suspendida) en `app-idor.db` |
| **Revisión visual con ≥ 2 ONG de paletas distintas** | ✔ en capturas | T11: ONG verde sin logo, naranja/azul con logos, sin fila y hostil, a 1280 y 375 px; 6 hallazgos resueltos (abajo). **No** se abrió en el navegador real del usuario |
| Diferidos de la F3 que entraban (0043, arnés con rol, `WITH CHECK`, `db["from"]`, `:1267`, `cacheControl`, metadata del layout, `/login` y `/ui-mobile`) | ✔ | T1, T3, T5, T11 |
| Migración reversible | ✔ | `rollback-0043`, `rollback-0044`, `rollback-0045` en `tenancy-rollback.md`; ensayo 0045→0026 (abajo) |

## Cifras de la corrida final (2026-12-04, después de `pnpm db:reset`)

| Comando | Resultado |
|---|---|
| `pnpm db:reset && pnpm test:db` | **26 archivos, 1140 tests**, todos verdes a la primera, 312,7 s (F3: 24 y 1049). `performance.db` "agenda del día" **no falló** esta vez (flaky conocido del planner, 3 apariciones en la fase) |
| `pnpm test` | **188 archivos, 2239 tests**, todos verdes (F3: 170 y 2072) |
| `pnpm exec tsc --noEmit` | 0 errores |
| `pnpm lint` | 0 errores (15 warnings preexistentes) |
| `pnpm e2e:f3` | **48/48 en `TENANT_DB_MODE=jwt` y 48/48 en `filter`** (6 archivos), contra `next start` real. `E2E F3: OK (modos: jwt filter)` |
| `bash scripts/verify-cache-headers.sh` | exit 0, 30 verificaciones OK, 0 fallas (incluye `/miong/../admin` → 307 `private, no-store`) |
| `scripts/rollback-tenancy-rehearsal.sh rehearsal --yes-local` | `verify` `RESULTADO: PASS (0 FAIL)` al migrar y al reaplicar; reversa 0045→0026 deja el esquema idéntico a 0025 y al reaplicar es idéntico a la primera migración; datos de TGG iguales salvo `updated_at` en `doctors` y `strains`; conteos y md5 idénticos (30 tablas pre, 36 post). Los bloques `rollback-0043`, `rollback-0044` y `rollback-0045` están en `tenancy-rollback.md` y el script los recorrió ("reversa 0045/0044/0043 aplicada") |

### `next build` real

`NEXT_DIST_DIR=.next-f4-build` con variables mínimas en la línea de comandos (Supabase local, `MIONG_ROOT_DOMAIN`, `PLATFORM_HOST`, valores centinela para `TENANT_HEADER_SECRET` y `VERCEL_API_TOKEN`, `TENANT_DB_MODE=filter`): `✓ Compiled successfully in 5.1s`, páginas `13/13`, exit 0. Rutas: **3 estáticas (`○`: `/_not-found`, `/plataforma/login`, `/ui-mobile`)** y **54 dinámicas (`ƒ`)** (F3: 5 y 51; `/login` y `/acceso-denegado` pasaron a dinámicas por la marca).

Bundle del navegador (`<distDir>/static`, 83 archivos, 2,7 MB), `grep -rlF`:

- Nombres `SUPABASE_SERVICE_ROLE_KEY`, `TENANT_HEADER_SECRET`, `SUPABASE_JWT_SECRET`, `VERCEL_API_TOKEN`, `VERCEL_PROJECT_ID`: **0 archivos** en el cliente (en el servidor aparecen en 16, 6, 10, 2 y 4).
- Valores (centinelas de header y de Vercel, service role real local, JWT secret real local) y la anon key: **0 archivos**.
- `tenant_service`, `PLATFORM_DB_ALLOWLIST`, `signTenantServiceToken`, `PENDING_MIGRATION`, `x-tenant`: **0 archivos** en el cliente (`tenant_service` en 13 del servidor, `signTenantServiceToken` en 5, `x-tenant` en 6).
- Salvedad igual que en la F3: el control positivo con la anon key da 0 en el cliente (el cliente de navegador de Supabase no se usa), así que no prueba por sí solo que el `grep` encuentre algo; el método sí encuentra `tenant_service` en `server`.

Limpieza: `tsconfig.json` modificado por Next, restaurado con `git checkout`; `.next-f4-build` y `.next-verify` borrados; sin procesos de `next`/`vitest` colgados. Nota: después del ensayo de reversa la base local queda con el dataset del ensayo; correr `pnpm db:reset` antes de volver a testear.

## Rulings de la fase (decisiones del controlador, sin consulta)

Copiados tal cual del ledger de la F4:

- Logos de TGG se suben a mano desde Ajustes → Marca tras el deploy (sin script); TGG muestra isotipo neutro unos minutos. Costo si falla: marca vacía un rato.
- Sin SVG de ONG; solo PNG/WebP/JPEG ≤ 512 KB (evita XSS/scripts embebidos). Costo: una ONG con solo SVG debe convertir.
- Si el SVG de MiONG (P8) no llega antes de la T10, se usan los PNG de `~/Desktop/MiONG-logo/`. Costo: reemplazo posterior.
- Hospedado: las migraciones 0043–0045 se aplican al hospedado al cierre de la fase (el usuario autorizó trabajar directo en TGG; respaldo antes). Hecho el 2026-12-04.
- Política de costo: opus + review completa solo en T1 (0043/`getTenantDb`) y T3 (0044–0045/storage de marca); sonnet con una review por grupo (A: T2+T4, B: T5+T6, C: T7+T8, D: T9+T10); T11 sin review propia; T12 + review final opus (una ola de fixes).
- Decisiones de diseño tomadas durante la fase (de los reportes y rulings de tareas): el placeholder del nombre es `{{ong.name}}`; `getBranding` sin fila usa `BASE_PALETTE` y `tenants.name` (la creación automática de la fila es de F6); no hay migración 0046 (el default parametrizado coincide con el `displayName` de TGG y los overrides guardados quedan intactos); `getTenantSiteBase` falla cerrado y el entorno solo vale para TGG legado o dev/test; una falla de lectura de la marca da marca base con `console.error` (no 500), salvo denegación de ONG, que se relanza; el permiso de editar marca es solo del Presidente.

## Riesgos aceptados

- **`serverActions.bodySizeLimit` en 12 MB, global** (`next.config.ts`): Next bufferiza hasta 12 MB antes de que corra la action; el logo se corta por `File.size > 512 KB` ya dentro. Solo lo alcanza un Presidente autenticado; es la misma exposición que comprobantes y documentos. Aceptado en la review del grupo D.
- **`getCaja` trae todos los movimientos** de las cuentas (el saldo se calcula en código): `tenant_service` no puede leer la vista `finance_account_balances`. Pesado con historial largo; destino F6/F7 (RPC o suma SQL).
- **`assets.ts` valida solo la cabecera de bytes**: un PNG/JPEG real con HTML añadido pasa. Mitigado por el `content-type` del servidor, `upsert: false`, nombres con uuid y la ausencia de SVG.
- **Un logo WebP no se incrusta en los PDF** (`pdf-lib` no lo soporta): el PDF sale sin logo (documentado); la UI y los correos sí lo usan.
- **Logos reemplazados no se borran de Storage** (huérfanos sin impacto); `saveBranding` y `uploadBrandLogo` son last-write-wins, no atómicos.
- **El nombre y el lema solo se recortan** (`trim`): no se filtran caracteres de control ni bidi más allá del saneado del `<title>`; un nombre hostil deja `{{ong.name}}` literal en el título (inerte).
- Los mails y el bot leen la marca con una consulta extra por llamada (`getTenantSiteBase` hace 2 queries por llamada del bot, sin caché).
- `/ui-mobile` es una ruta de diseño con verde fijo (404 en `next start`); el `guide-mock` y las firmas conservan el verde de TGG (ilustraciones externas, excluidas del test).
- Siguen vigentes los riesgos de la F3 (plan B por defecto, rol único `tenant_service`, firma v1 sin timestamp, `Vary: Host` por `writeHead`, etc.; ver `FASE-3-INFORME.md`).

## Minors diferidos, por destino

**F5 (integraciones, bot, crons)**
- Credenciales de Meta por ONG; guard legado en `sendReply`, `confirmacion.realDeps` y el cron de inactividad; webhook y crons siguen atados a TGG (`LEGACY_INTEGRATION_TENANT_ID`).
- Caso del cron con secret válido (borraría borradores) y del webhook firmado que depende de `META_APP_SECRET`.
- `recordOutbound`/`runner.ts` y `meta/tenant.ts` (lee entorno al llamar vs `config.ts` en módulo).
- El bot repite un `{{ong.email}}` tipeado por el paciente (impacto nulo).

**F6 (plataforma)**
- Creación automática de la fila de `tenant_branding` al dar de alta una ONG (hasta entonces `BASE_PALETTE` + `tenants.name`) y contenido por defecto sin datos de TGG; lista "contenido editable por ONG" en el reporte de la T7.
- `getCaja` (RPC o suma SQL); `getBrandingForDocument` no loguea el nombre del error (loguear `error.name` sin datos de ONG); `loadBranding` traga errores que no son de denegación (oculta una 0045 faltante); unificar el nombre visible (`Branding.displayName`) con el legal donde aún se mezclan.
- Todos los minors de dominios de la F3 (re-chequeo de TXT, throttle de "Verificar ahora", TLDs reservados, caché de 30 s, griefing de `pending`, expiry sin `updated_at`, política `misconfigured`, `page.tsx` que traga el error de proveedor, token viejo en reclamo intercalado, `listSupplies`).
- `performance.db` "agenda del día" (flaky del planner, 3 veces en la F4): investigar si falta un índice por tenant.

**F7 (endurecimiento)**
- Superadmin y MFA reales en el arnés; test de carrera de dominios posiblemente inestable; test de la lista blanca de `platform/tenants.ts`; tipar los helpers de asociación (`Pick<TenantDb,"from">`); regla de la auditoría de cachés para `revalidatePath`/`revalidateTag`; `allowed_mime_types`/`file_size_limit` a nivel bucket (la F4 valida tipo y tamaño en código solo para logos); rol más estrecho para el sitio público; carrera del throttle MFA; superadmin sin factor; flood de hosts desconocidos; firma v2 con timestamp; el resto de los minors de la F7 del informe de la F3.
- Decodificar logos con `sharp` (descarta un archivo real con HTML añadido); filtrar caracteres de control y bidi en `display_name`/`tagline`; `declaracion-pdf.ts:100` incrusta la firma del paciente (flujo público) sin tope de dimensiones del IHDR (pasar por `imageDimensions`/`dimensionsOk`); borrar logos huérfanos; `night` rojizo con `primary` gris o negro (derivación con s=0); snapshot de los derivados de TGG en `css.test.ts`; `no-literals` no escanea `.md`/`.json`/`public/`/`e2e`.
- `fixPalette` oscurece `primary` contra blanco fijo (decisión de diseño de T2; revisar si una ONG pide texto oscuro sobre su color primario).

**Final de rama / externos**
- Review final con opus de toda la F4: hecha (código listo; una ola de fixes solo de docs, aplicada).
- Externos: revisión legal de la plantilla de textos legales (P6); SVG de MiONG (P8); `manifest` web (hoy no existe); `lang` fijo `es-AR`.

## Hallazgos visuales (T11)

Resueltos en `e22885f`:
1. Botones Cambiar/Quitar solapados en Ajustes → Marca (editor responsive, columnas con ancho útil).
2. Copy del editor decía 60/140 caracteres y la base permite 80/160 (límites únicos compartidos).
3. Aviso de contraste "4,5 a 1 (mínimo 4,5)" por redondeo (truncado coherente).
4. Login de ONG no TGG con manchas verde/lima de TGG (fuera los colores de TGG en otras ONG).
5. Panel admin con solo el sidebar de la marca (los números, fondos y botones leen la marca).
6. Wordmark horizontal dentro del marco circular del isotipo y caja de foto vacía en la portada de una ONG sin fotos.

No resueltos (con motivo):
- `/ui-mobile` con verde fijo en cualquier ONG (ruta de diseño; 404 en `next start`).
- `/acceso-denegado` sin marca ni composición cuidada (título pegado arriba).
- "Elegí tu camino" y "Nuestro club" vacíos en la captura full-page: probablemente animación GSAP por scroll o carga diferida; **no se verificó** (las capturas full-page no activan las secciones animadas).
- `guide-mock` con el verde de TGG (ilustración externa, excluida).
- Nombre hostil truncado en el círculo del logo (el placeholder queda literal, inerte).

Las capturas están en el directorio temporal de la sesión (`scratchpad/t11/shots`); si se necesitan, regenerarlas con `brand.e2e.ts`.

## Qué NO se probó (y por qué)

- **Previsualización en el navegador real del usuario** (Ajustes → Marca, subida de logos, contraste en vivo): solo tests de render, e2e contra `next start` y capturas automáticas.
- **Secciones animadas con GSAP/Lenis** de la portada (no se activan en una captura full-page).
- **SVG definitivo de MiONG** (P8): los PNG de `public/miong/` son provisorios.
- **Logo WebP en PDF**: no se incrusta (limitación de `pdf-lib`); sale sin logo.
- **`getCaja` con historial largo**: carga todos los movimientos.
- **Las migraciones 0043–0045 contra el hospedado con datos reales**: ya aplicadas al hospedado (`migration list` remota alineada hasta 0045), pero la suite de aislamiento y la app de la F4 corrieron solo en local; falta correr `scripts/verify-tenant-migration.sql` contra el hospedado.
- **Marca por dominio propio y por `slug.miong.com.ar` reales**, `Vary`/`no-store` a través de la CDN de Vercel: siguen pendientes de DNS (igual que la F3).
- **Correos reales por Resend** con la marca de la ONG (sin `RESEND_API_KEY` en local; se probó el armado, no el envío).
- Plan A (JWT) contra el PostgREST hospedado, superadmin con TOTP en navegador, carga con N ONG y revisión adversarial: sin cambios respecto de la F3.

## Bloqueos de release (no desplegar sin esto)

Además de los de `FASE-3-INFORME.md` (que siguen todos vigentes):

1. **Correr `scripts/verify-tenant-migration.sql` contra el hospedado** (`psql` con `DATABASE_URL`): 0043–0045 ya están aplicadas y anotadas en `estado-hospedado.md`.
2. **Dominio actual de TGG y DNS comodín antes de mandar tráfico** (`despliegue-fase-1.md`, "Fase 4"): el dominio actual de TGG da 404 hasta cargarlo y verificarlo en `tenant_domains`, y el enlace de firma del bot sale hacia `the-green-god.<MIONG_ROOT_DOMAIN>`. Orden: DNS comodín y Vercel, dominio de TGG verificado y primario, recién entonces tráfico.
2. **TGG tiene que subir su logo PNG o JPEG** (hay copias en `docs/brand/tgg/`) en Ajustes → Marca apenas se despliega; hasta entonces ve el isotipo neutro y los PDF salen sin logo.
3. **Rollback de la F4: revertir primero el código y después la base** (`rollback-0045` y `rollback-0043` con el código anterior ya publicado). No usar el Instant Rollback de Vercel a un commit anterior a la F3 (0041 sigue aplicada).
4. El código viejo en Vercel ya choca con el esquema nuevo (0035 y 0041): hay que desplegar la rama o pausar el proyecto.
5. Gates de deploy de la F3 sin cumplir: verificar HS256 con `tenant_service`, config de Auth, superadmin real (hoy 0), variables de Producción, Preview/staging con DNS.

## Rutas de los ledgers (ignorados por git; se pierden con `git clean`)

- F4: `.superpowers/sdd/2026-12-04-miong-fase-4-marca-tema-documentos/` (`progress.md`, briefs y reportes por tarea, diffs de review)
- F3: `.superpowers/sdd/2026-12-04-miong-fase-3-ruteo-y-tenantdb/progress.md`
- F1 y F2: `.superpowers/sdd/2026-12-03-miong-fase-1-tenancy-base/` y `.superpowers/sdd/2026-12-04-miong-fase-2-identidad/`

## Estado hospedado F4

**Estado hospedado F4: ver `docs/runbooks/estado-hospedado.md`.** 0043, 0044 y 0045 están aplicadas (2026-12-04, con respaldo previo).
