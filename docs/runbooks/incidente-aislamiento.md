# Incidente de aislamiento entre ONG

Se llama incidente de aislamiento a todo caso en que los datos, la marca, una sesión o un mensaje de una ONG llegaron, o pudieron llegar, a otra ONG. Es el peor incidente de MiONG: se trata como crítico hasta demostrar lo contrario.

- **Disparador:** alerta `cross_tenant_session` o `webhook_identifier_mismatch` (ambas en **Alertas** del panel de plataforma), reporte de una ONG o de un socio ("veo datos de otra organización"), hallazgo del pentest (`pentest-checklist.md`) o un test de aislamiento en rojo (`pnpm test:db`, suite en `supabase/tests/isolation/`).
- **Quién lo corre:** el superadmin con rol `owner` (suspender y exportar son capacidades de `owner`; ver `plataforma.md`). El rol `support` y el `readonly` solo investigan.
- **A quién avisar:** al responsable del producto de inmediato; al asesor legal en cuanto haya indicio de datos personales expuestos; a las Presidencias de las ONG afectadas según lo que decida el asesor (ver "Notificación").

## 1. Detección y primera lectura (15 minutos)

1. En el panel de plataforma, **Alertas**: anotar tipo, ONG, contador y hora de las alertas abiertas. Tipos relevantes:
   - `cross_tenant_session` (warning): una sesión de una ONG llegó al host de otra. El sistema ya la rechaza; es una alerta de intento, no de fuga.
   - `webhook_identifier_mismatch` (critical): un webhook de Meta con identificadores (número, página, cuenta) que no son de la ONG de la URL. Se descartó el evento.
   - `webhook_invalid_signature` (warning): firma inválida; sin cruce, pero muchas seguidas son un ataque.
   - `integration_unreadable` (critical): una integración no se pudo descifrar; ver `integraciones-meta.md`.
2. Reproducir sin tocar nada: el reporte tiene que traer ONG de origen, ONG afectada, URL y hora. No pedir capturas con datos personales: alcanza el host y la pantalla.
3. Clasificar:
   - **A, intento rechazado** (solo alerta, nadie vio datos ajenos): vigilar y abrir un ticket; no hace falta contener.
   - **B, exposición posible o confirmada de datos, marca o archivos de una ONG a otra:** seguir con la contención.

## 2. Contención

Orden de menor a mayor impacto. Parar apenas se corte la fuga y verificar.

1. **Suspender la ONG afectada o la origen** desde **ONG → detalle → Controles → Suspender** (motivo de al menos 20 caracteres, sin datos personales). Corta al instante en la base (`tenant_is_active`) y bloquea las sesiones; el 503 de la interfaz puede tardar hasta 30 s en otras instancias de Vercel (`plataforma.md`, "Cachés entre instancias"). Si hay duda sobre cuál es la ONG origen, suspender las dos.
2. **Fuga por el camino de datos del servidor:** `TENANT_DB_MODE` define cómo el servidor lee las ONG (`filter` o `jwt`, `src/lib/tenant/db.ts`). Si el incidente apunta al filtro del servidor, pasar a `jwt` (la RLS de la base aísla con el rol `tenant_service`) solo si en ese entorno ya se verificó que PostgREST acepta el token (`despliegue-fase-1.md`, "Plan A o plan B"); no cambiar de modo sin esa verificación. Cambia la variable en Vercel y se redespliega. Sin un valor válido el servidor **falla cerrado**: nunca cae a `service_role` sin filtro.
3. **Sospecha sobre los encabezados firmados del ruteo** (el proxy firma `x-tenant-*` con `TENANT_HEADER_SECRET`): rotar `TENANT_HEADER_SECRET` según `rotacion-claves.md`. Invalida cualquier encabezado forjado o filtrado.
4. **Webhook:** en **Ajustes → Integraciones** de la ONG, "Generar URL nueva" (la anterior deja de valer al instante) o **Desconectar** (borra las credenciales cifradas; reversible volviendo a cargarlas).
5. **Código:** si la causa es un cambio reciente, volver al despliegue anterior en Vercel (Deployments → Promote del anterior). Si hay migraciones por medio, la reversa de la base es aparte (`tenancy-rollback.md`; primero el código).
6. **Sesiones filtradas:** una contraseña restablecida o un usuario deshabilitado desde Roles corta el acceso del usuario; para todos los de una ONG, la suspensión ya bloquea las sesiones (ban de Auth).

## 3. Alcance

Responder tres preguntas por escrito: qué ONG, qué datos, durante cuánto tiempo.

1. **Auditoría de plataforma** (solo agregar; nadie puede editarla). Desde el panel (**Auditoría**) o con SQL de solo lectura contra la base:
   ```sql
   select at, actor_role, tenant_id, action, meta
   from platform_audit_log
   where at >= '<inicio de la ventana>'
   order by at;
   ```
   Cubre acciones de plataforma (estado, soporte, exportación, purga), no cada lectura de datos de las ONG.
2. **Alertas de la ventana:**
   ```sql
   select at, kind, severity, tenant_id, count, last_at, resolved_at
   from platform_alerts
   where at >= '<inicio de la ventana>'
   order by at;
   ```
3. **Logs de Vercel** (Runtime Logs, filtrando por la ruta y el host involucrados; solo conteos y códigos, nunca datos). Los logs de Vercel tienen retención limitada por plan: exportarlos ya.
4. Acotar la **primera y la última** respuesta con fuga: fecha del despliegue o cambio que la introdujo (`git log`) hasta el momento de la contención.
5. Determinar qué datos pasaron: marca y textos públicos (impacto bajo), datos de socios o pacientes (**datos de salud, sensibles**), archivos de Storage (`org-documents`, `finance-receipts`) o mensajes de WhatsApp.

## 4. Notificación

Plazos, a quién y contenido de la notificación de incidentes **están por confirmar con el asesor legal** (checklist §22.A.5 de la spec). Hasta tener esa respuesta, regla provisoria: avisar a las Presidencias de las ONG afectadas, sin demora indebida y dentro de las 72 horas desde que se confirma la exposición de datos personales (plazo tomado como referencia de buenas prácticas; **no** es un plazo legal confirmado).

Contenido mínimo del aviso a la ONG: qué pasó, qué datos y cuántas personas aproximadamente, desde cuándo y hasta cuándo, qué se hizo para contenerlo, qué puede hacer la ONG y un contacto. La ONG es la responsable del tratamiento: decide, con el asesor, si notifica a las personas y a la autoridad (borrador del DPA: `docs/legal/DPA-encargado-BORRADOR.md`).

## 5. Verificación y reapertura

1. Corregir la causa y agregar el test que la habría detectado (regla de la spec §12.9: todo bug de aislamiento suma un test en `supabase/tests/isolation/`).
2. Correr la suite de aislamiento: `pnpm test:db` (necesita `pnpm db:start`). Tiene que estar verde. Si el cambio toca el ruteo, correr además `pnpm e2e:f3`.
3. Reactivar con **ONG → detalle → Controles → Reactivar** (quita el bloqueo salvo a quienes tienen `disabled_at`). Mirar las alertas durante al menos un día hábil.
4. Si se rotó una clave, verificarlo con el procedimiento de `rotacion-claves.md`.

## 6. Cierre y post mortem

Dentro de los 5 días hábiles: línea de tiempo, causa raíz, alcance real, qué detectó el problema y cuánto tardó, qué se cambió, qué test se agregó y qué se ajusta en el proceso (alertas, pentest, revisión de cambios). Archivar el documento fuera del repo (contiene datos del incidente) y dejar acá solo la lección general si corresponde. Resolver las alertas en el panel (rol `owner`).
