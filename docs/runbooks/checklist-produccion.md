# Checklist de salida a producción y go/no-go del piloto (Fase 7)

Para pasar de "cerrado en local" a "una segunda ONG real usando MiONG". Cada ítem tiene un responsable, la evidencia que se espera y una casilla. **Ningún ítem lo marca un agente por su cuenta:** la casilla la tilda quien figura como responsable, pegando la evidencia (salida del comando, captura, enlace). Estado del hospedado al 2026-12-05: 0001 a 0048 aplicadas; 0049 y 0050 pendientes; el código en Vercel sigue siendo el viejo (anterior a la F3).

Responsables: **U** = usuario (dueño del proyecto), **C** = controlador (agente o persona que opera), **L** = asesor legal, **P** = persona que haga el pentest.

## A. Base de datos

| # | Ítem | Resp. | Evidencia esperada | OK |
|---|---|---|---|---|
| A1 | Respaldo de esquema y datos del hospedado fuera del repo, justo antes de tocar nada | C | Archivos del dump con fecha y tamaño; ubicación anotada | [ ] |
| A2 | Confirmar que 0046, 0047 y 0048 están aplicadas (se aplicaron el 2026-12-05) y aplicar **0049 y 0050 en ese orden** con `supabase db push --linked` | C | `supabase migration list` remota alineada hasta 0050 | [ ] |
| A3 | `scripts/verify-tenant-migration.sql` contra el hospedado (`psql "$DATABASE_URL" -v ON_ERROR_STOP=1 < scripts/verify-tenant-migration.sql`) con los chequeos 10b a 10e | C | `RESULTADO: PASS` pegado | [ ] |
| A4 | Verificar que `select count(*) from tenants where id not in ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-0000000000ff')` da 0 **antes** de abrir Ajustes a otra ONG | C | Salida con `0` (si no es 0, ver la ONG y los ids de Meta ya cargados) | [ ] |
| A5 | **Confirmar que `purge_tenant_rows` borra `auth.users` en el hospedado**: crear una ONG de prueba, cancelarla, vencer `purge_after` y correr la purga | C | Conteo de `auth.users` de esa ONG en 0 antes y después, auditoría con actor `system`; si falla, anotar el error exacto | [ ] |
| A6 | Respaldos programados (Supabase Free no tiene) y un ensayo de restore sobre una copia real | U | Cronograma definido y un restore probado (ver `backup-restore.md` y `restore-por-ong.md`) | [ ] |

## B. Configuración y secretos

| # | Ítem | Resp. | Evidencia esperada | OK |
|---|---|---|---|---|
| B1 | Config de Auth a mano según `auth-config-hospedado.md` (registro abierto desactivado, rate limits, TOTP, Confirm email desactivado) | U | Capturas del panel de Supabase | [ ] |
| B2 | Superadmin real creado con `scripts/create-platform-admin.ts … --yes-hosted` y TOTP registrado en la misma sesión | U | Fila en `platform_admins`, login en `plataforma` con aal2 | [ ] |
| B3 | Variables de Vercel **Production**: `MIONG_ROOT_DOMAIN`, `PLATFORM_HOST`, `TENANT_HEADER_SECRET`, `TENANT_DB_MODE` (`filter` hasta verificar HS256), `VERCEL_API_TOKEN`, `VERCEL_PROJECT_ID`, `VERCEL_TEAM_ID` (si aplica), `SITE_URL`, `RESEND_API_KEY`, `MAIL_FROM`, `INTEGRATIONS_KEK_1`, `INTEGRATIONS_KEK_CURRENT`, `CRON_SECRET`, `AI_GATEWAY_API_KEY`, `RATE_LIMIT_PEPPER` (sin ella, producción usa el pepper de desarrollo, inseguro). Sin `DEV_TENANT_SLUG` | U | Lista de nombres (no valores) de `vercel env ls production` | [ ] |
| B4 | `INTEGRATIONS_KEK_1` guardada en el gestor de secretos del equipo (perderla es perder las credenciales cifradas) | U | Confirmación de dónde está guardada | [ ] |
| B5 | DNS comodín `*.miong.com.ar` y dominio actual de TGG, **en este orden** (a, b, c del `CHECKPOINT-miong.md`): (a) DNS comodín, (b) dominio de TGG cargado y verificado en `tenant_domains` como primario, (c) recién entonces tráfico de producción | U | `dig` del comodín; `tenant_domains.status = 'verified'`; un host inventado da 404 rápido | [ ] |
| B6 | `scripts/verify-cache-headers.sh` contra el host real (CDN de Vercel) | C | Salida `OK` sin `FAIL`, `Vary: Host` y `private, no-store` en el panel | [ ] |
| B7 | Verificar HS256 con `tenant_service` contra el PostgREST hospedado antes de pasar a `TENANT_DB_MODE=jwt` | C | Resultado de la verificación (si se queda en `filter`, anotarlo) | [ ] |

## C. Cutover de The Green God (orden fijo)

| # | Ítem | Resp. | Evidencia esperada | OK |
|---|---|---|---|---|
| C1 | **Antes de desplegar:** cargar la fila de `tenant_integrations` de TGG con `scripts/migrate-tgg-integration.ts` (simulacro, luego `--yes-hosted --i-have-a-backup`). La cuña `/api/webhooks/meta` lee de la base; sin la fila el bot de TGG deja de recibir | C | Salida del script con conteos; fila presente | [ ] |
| C2 | Desplegar la rama a Vercel (el código viejo ya choca con el esquema; **no usar el Instant Rollback** a un commit anterior a la F3) | C | Deploy en verde | [ ] |
| C3 | Probar el webhook de TGG con un mensaje real de WhatsApp de punta a punta | U | Captura del mensaje y la respuesta | [ ] |
| C4 | **Después:** retirar la cuña `/api/webhooks/meta`, las variables de Meta y las entradas del guard legado que sobren (`integraciones-meta.md`) | C | Commit de retiro y variables borradas | [ ] |
| C5 | TGG sube su logo PNG o JPEG en Ajustes → Marca (copias en `docs/brand/tgg/`) | U | Captura | [ ] |
| C6 | Cargar el número de chat público de TGG en Ajustes → Integraciones | U | Botón de volver a WhatsApp visible tras firmar | [ ] |

## D. Verificación en navegador real (no automatizada)

| # | Ítem | Resp. | Evidencia esperada | OK |
|---|---|---|---|---|
| D1 | Panel de plataforma: alta de ONG, planes y cupos, suspender, reactivar, cancelar, exportar | U | Capturas de escritorio (1280 px) y móvil (375 px) | [ ] |
| D2 | Ajustes → Soporte, Marca e Integraciones de una ONG; verificación de ids de Meta con un token real | U | Capturas y el mensaje de error de un id ajeno | [ ] |
| D3 | Página de ONG suspendida (503 con marca de la ONG) y portada con GSAP | U | Capturas | [ ] |
| D4 | Mail real de invitación y de aviso por Resend | U | Mail recibido, no cae en spam | [ ] |
| D5 | MFA del superadmin con clic humano | U | Login con TOTP | [ ] |

## E. Prueba de carga, pentest y legal

| # | Ítem | Resp. | Evidencia esperada | OK |
|---|---|---|---|---|
| E1 | Prueba de carga con N ONG según `prueba-de-carga.md`, contra `next start` y luego contra un preview con DNS real; umbrales del runbook | C | Plantilla de resultados completa, 0 cruces de aislamiento | [ ] |
| E2 | **Pentest humano** con `pentest-checklist.md`: cero hallazgos críticos o altos abiertos (el ítem 7.4 del CSV ya está corregido: confirmar que ninguna celda se evalúa en Excel o Sheets) | P | Checklist completa con resultados y hallazgos cerrados | [ ] |
| E3 | Firma del asesor legal sobre `docs/legal/DPA-encargado-BORRADOR.md` y `docs/legal/registro-bases-BORRADOR.md` y sobre los términos, privacidad y consentimientos (P6); registro AAIP | L | Documentos firmados | [ ] |
| E4 | **Modelo de app de Meta por ONG decidido** (P4): app propia por ONG o app compartida de MiONG con tokens por ONG | U | Decisión escrita | [ ] |
| E5 | Ids de Meta de ONG guardados antes de la F7 re-verificados contra Graph (gate de runbook en `integraciones-meta.md`) | C | Lista de ONG con ids verificados | [ ] |
| E6 | Runbooks leídos por quien opera: `incidente-aislamiento.md`, `restore-por-ong.md`, `rotacion-claves.md`, `plataforma.md` | C | Confirmación | [ ] |

## F. Go/no-go final

El **go/no-go lo firma el responsable (el usuario)** cuando A a E están en verde o con una excepción aceptada por escrito. Sin firma no entra la segunda ONG real.

- [ ] Todos los ítems A a E tildados o con excepción escrita y aceptada.
- [ ] Review final de rama (opus) hecha y su ola de fixes aplicada.
- [ ] Decisión de PR tomada (un solo PR para las Fases 0 a 7; push solo con OK explícito del usuario).

Firma y fecha: ______________________  Decisión: GO / NO-GO

## G. Piloto con la ONG real (paso humano posterior)

El piloto empieza después del go y tiene su propio criterio de aborto:

- **Abortar si:** aparece un cruce de datos entre ONG (aplicar `incidente-aislamiento.md`), una caída sostenida del servicio, una pérdida de datos, o un hallazgo crítico del pentest.
- **Cómo abortar:** suspender la ONG desde el panel de plataforma (corta sesiones y servicio al instante), exportarla (`exportTenantAction`, ZIPs de 24 h en `platform-exports`) y avisar a la ONG. La retención de 90 días permite reactivar o purgar después.
- **Seguimiento:** alertas de plataforma, uso contra los cupos del plan y el log de auditoría durante las primeras dos semanas.
