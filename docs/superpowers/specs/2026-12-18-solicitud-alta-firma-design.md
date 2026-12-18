# Solicitud de alta a la Asociación (firma online en Documentos) — Diseño

Fecha: 2026-12-18. Estado: pendiente de aprobación.

## Intención y por qué

Quien quiere asociarse tiene que leer y firmar online una «Solicitud de alta a la Asociación», con el mismo método que la declaración jurada (DJ): texto exacto firmado, firma manuscrita en pantalla, versión, fecha y hash como evidencia. Se firma en el paso **Documentos**, no al final. El abogado todavía no pasó el texto oficial: se redacta un borrador de cero y la feature queda lista para cambiarlo después sin tocar código de lógica.

## Goals

- Un documento firmable dentro de Documentos, en el formulario web y en el enlace de firma (WhatsApp).
- Evidencia por firma: texto exacto, firma, versión, fecha de firma, hash SHA-256 (texto + firma).
- Que el equipo vea la solicitud firmada (PDF) en el panel y que cuente en el checklist del legajo.
- Que cambiar el texto cuando llegue el oficial sea tocar un solo archivo y subir la versión.
- Que sumar otro documento firmable en el futuro no requiera migración.

## Non-goals

- Migrar la DJ a la tabla nueva (queda como está, columnas `dj_*`).
- Firma única conjunta DJ + solicitud.
- Editor del texto desde el panel.
- Firma de menores o de representante legal.
- Contenido legal definitivo (lo da el abogado).

## Anti-goals

- Poder enviar la solicitud de asociación sin la solicitud de alta firmada.
- Que el texto firmado lo decida el navegador: siempre se rearma en el servidor.
- Que la firma se vea en listados o en la bandeja (dato sensible, solo detalle del lead).

## Constraints

- Next.js con cambios incompatibles: leer `node_modules/next/dist/docs/` antes de escribir código (AGENTS.md).
- Multi-tenant: tabla nueva con `tenant_id`, RLS forzada, política `tenant_isolation` restrictiva y trigger `forbid_tenant_change`, como `0086`. Permisos de `tenant_service` desde `supabase/tests/isolation/tenant-service-grants.json` y regenerados con `scripts/gen-tenant-service-trim.ts` (no a mano).
- Migraciones desde `0099`.
- El lead no existe hasta que se firma la DJ (último paso): la firma de la solicitud espera en el borrador hasta entonces, igual que los archivos subidos.
- Copy es-AR. Tests focalizados; sin `test:db` completo (el aislamiento lo prueba el usuario a mano).

## Enfoques considerados

- **A. Columnas `sa_*` en `leads`.** Copia exacta de la DJ; rápido, pero cada documento futuro suma 5 columnas.
- **B (elegido por el usuario): tabla genérica `lead_firmas`.** Un tipo por documento, extensible sin migración. Cuesta una migración con aislamiento y una lectura nueva.
- **C. Una sola firma al final que cubra ambos.** Menos fricción, pero no cumple «firmar en Documentos» y la evidencia es más débil. Descartado.

## El cómo

**Tabla `lead_firmas`.** `id`, `tenant_id`, `lead_id` (FK a `leads`, `on delete cascade`), `kind` (check: `solicitud_alta`), `texto`, `firma` (PNG data URL), `version`, `hash`, `firmada_at`, `created_at`. Única por (`lead_id`, `kind`). `tenant_service`: select e insert.

**Texto.** Archivo propio `src/lib/asociacion/solicitud-alta.ts`, al estilo de `declaracion-jurada.ts`: `SA_VERSION`, `SA_LEGAL_REVIEW = "pendiente"`, `buildSolicitudAlta(patient, org, signedAt)` y `saPlainText(doc)`. Mismo tipo de documento que la DJ (título, subtítulo, párrafos, cierre, firma). Si faltan razón social o CUIT de la ONG, falla igual que la DJ. Borrador: el paciente solicita ser admitido como asociado/a; declara conocer y aceptar el estatuto y reglamento; se compromete a uso personal sin ceder ni comercializar; acepta las condiciones de aporte/canon que fije la ONG (sin montos en el texto); consiente el tratamiento de sus datos personales y de salud (Ley 25.326); puede pedir su baja cuando quiera.

**Pantalla de firma.** `FirmaStage` se generaliza (título, texto de la acción) para firmar cualquier documento; la DJ sigue igual. En `DocumentosStep` aparece primero una tarjeta «Solicitud de alta a la Asociación» con «Leer y firmar», y queda como tildada al firmar. «Continuar» exige esa firma además de los 5 archivos.

**Guardado mientras no hay lead.**
- Enlace de firma: acción nueva `signSolicitudByToken(token, firma, code?)` guarda la firma y su fecha en el borrador (`sa_firma`, `sa_firmada_at`), validando token y código como las demás acciones del enlace. Si vuelve a abrir el enlace, ve la solicitud como firmada.
- Formulario web: la firma queda en el navegador y viaja con el envío final (como la DJ).
- Vista previa del texto: acción de servidor análoga a `previewByToken` para el enlace, y a la que ya use el formulario web para la DJ.

**Envío final.** `createAsociacionLead` recibe la firma de la solicitud. Rearma el texto en el servidor, calcula el hash y, justo después de crear el lead, inserta en `lead_firmas`. Si no hay firma → error `solicitud_pendiente`. Si el insert falla, se borra el lead recién creado y se devuelve error para que se libere el borrador (nunca queda un lead sin su solicitud). Las acciones del enlace y del formulario web lo propagan.

**Ver en el panel.** Ruta nueva `GET /admin/leads/:id/solicitud` (calco de `/declaracion`: permiso `bandeja`, tenant de la sesión, `?descargar=1`, sin caché). El PDF reutiliza `buildDeclaracionPdf` generalizado con el título del documento. En el detalle del lead y en el checklist del legajo (`legajo-actions.ts`) aparece «Solicitud de alta firmada» con enlace al PDF.

**Tests (focalizados).** Texto y variantes del documento, hash, gate de «solicitud pendiente» en el envío, estado del borrador al volver a abrir el enlace. Sin `test:db`.

## Queda al constructor

Texto exacto del borrador (según lo arriba), ubicación visual de la tarjeta, mensajes de error, el detalle del generador de grants y la vista previa del formulario web (leer cómo resuelve hoy la DJ).

## Decisiones mías (a revisar)

- Fecha del texto = fecha del envío final (igual que la DJ), no la del momento exacto de firma; `firmada_at` guarda el momento real de firma en el enlace y el del envío en la web.
- Obligatoria también para enlaces ya generados antes del cambio: al abrirlos se les pide firmarla.
- La copia por email de la DJ firmada (`enviarCopiaFirmada`) no incluye la solicitud en esta versión.
- «Entra al legajo» se resuelve como ítem del checklist y PDF descargable desde la ficha; no se funde dentro del PDF del legajo.

## Riesgos

Enlaces en curso al desplegar (se cubre con la decisión de pedírsela). Aislamiento de la tabla nueva: lo prueba el usuario a mano.
