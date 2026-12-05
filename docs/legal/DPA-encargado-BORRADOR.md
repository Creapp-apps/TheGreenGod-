# Contrato de encargo del tratamiento de datos (DPA) — MiONG y cada ONG

> **BORRADOR para revisión del asesor legal, no es asesoramiento.**
> Redactado por el equipo técnico a partir del checklist de la spec (`docs/superpowers/specs/2026-12-03-miong-multi-tenant-design.md`, §22 A, C y D). Las normas citadas son punto de partida y **deben confirmarse con el profesional**. Nada de esto debe firmarse sin su revisión. Los datos entre corchetes `[...]` se completan por ONG.

## 1. Partes y roles

- **Responsable del tratamiento:** la ONG `[razón social, CUIT, domicilio, representante]` (en adelante, la ONG). Decide para qué y cómo se tratan los datos de sus socios, pacientes y contactos.
- **Encargado del tratamiento:** MiONG `[razón social del titular de MiONG, CUIT, domicilio]` (en adelante, MiONG). Provee la plataforma de software y trata los datos **solo por cuenta y según las instrucciones documentadas de la ONG**.
- Cada ONG firma su propio contrato; no hay datos ni instrucciones compartidos entre ONG.

## 2. Objeto, duración y naturaleza del tratamiento

- Objeto: alojar y operar el sistema de gestión de la ONG (socios, expedientes REPROCANN, turnos, dispensario, finanzas, bandeja de WhatsApp e Instagram, bot y sitio público).
- Duración: la del servicio, más la retención posterior del punto 7.
- Categorías de personas: socios, pacientes, aspirantes (leads), contactos, personal y médicos de la ONG.
- Categorías de datos: identificación y contacto (nombre, DNI, domicilio, teléfono, email), fecha de nacimiento, **datos de salud** (expedientes, diagnóstico, médico tratante, consentimientos, dispensas), finanzas de la ONG y mensajes. El detalle por tabla está en `docs/legal/registro-bases-BORRADOR.md`. Los datos de salud son **datos sensibles** (Ley 25.326).
- Finalidad: exclusivamente la gestión de la ONG. MiONG no usa los datos para fines propios ni los vende o cede.

## 3. Obligaciones de MiONG

1. Tratar los datos solo según instrucciones de la ONG; informarle si una instrucción le parece contraria a la ley.
2. Confidencialidad: el personal de MiONG con acceso está obligado a guardar secreto.
3. Medidas de seguridad (punto 5).
4. No contratar subencargados fuera de los listados en el punto 4 sin aviso previo a la ONG `[plazo de aviso: a definir]` y posibilidad de oponerse.
5. Asistir a la ONG para atender los derechos de acceso, rectificación y supresión de las personas, con las herramientas del sistema (por ejemplo, la exportación de datos: hoy hasta 1 GB de archivos por exportación, en partes de hasta 100 MB; para volúmenes mayores, exportación a medida por el equipo técnico).
6. Facilitar la información necesaria para demostrar el cumplimiento y permitir auditorías razonables `[alcance y frecuencia: a definir]`.
7. Acceso de soporte: solo con **habilitación expresa de la ONG**, de solo lectura, por un máximo de 60 minutos por concesión, con motivo, auditado y visible para la ONG. El diagnóstico **no muestra registros de negocio** (socios, pacientes, finanzas).

## 4. Subencargados

Proveedores que tratan datos por cuenta de MiONG. Verificar con el asesor los términos y el DPA vigente de cada uno (§22.17) y el régimen de transferencia internacional (§22.A.4).

| Subencargado | Qué trata | Ubicación | DPA / cláusulas |
|---|---|---|---|
| Supabase | Base de datos, autenticación y archivos de todas las ONG | `[región del proyecto: a confirmar]` | `[a obtener]` |
| Vercel | Ejecución de la aplicación, registros (logs) de acceso y de errores | `[regiones de las funciones: a confirmar]` | `[a obtener]` |
| Resend | Correos transaccionales (invitaciones, restablecimiento de contraseña, avisos de suspensión): destinatario y contenido | `[a confirmar]` | `[a obtener]` |
| Meta (WhatsApp Business e Instagram) | Mensajes entre la ONG y sus contactos; cada ONG conecta su propia cuenta y es la titular del vínculo con Meta | `[a confirmar]` | Términos de Meta; la relación con Meta la tiene cada ONG |
| Proveedor de IA (Vercel AI Gateway y el modelo configurado) | Texto de los mensajes entrantes para interpretar la intención del contacto (bot) | `[a confirmar]` | `[a obtener]`; informar a los usuarios del uso de IA (§22.15) |
| Mercado Pago | **No está activo hoy.** Si se incorpora: datos de cobro. La ONG no guarda datos de tarjeta | — | A revisar antes de activarlo (§22.18) |

## 5. Medidas de seguridad

Descripción técnica actual (a validar por el asesor y por quien haga la revisión de seguridad):

- **Aislamiento entre ONG** en la base: toda tabla de ONG tiene RLS forzada con política restrictiva por ONG; el servidor accede por un filtro de ONG o por un token de rol limitado de 30 segundos. Suite de pruebas de aislamiento contra la base real en cada cambio; prueba de penetración independiente antes del primer cliente externo (`docs/runbooks/pentest-checklist.md`).
- **Autenticación** por ONG, límite de intentos de acceso y de códigos TOTP; MFA obligatoria para el superadmin de plataforma.
- **Cifrado de las credenciales de Meta** de cada ONG con AES-256-GCM, atado a la ONG y al proveedor; claves en variables de entorno del servidor, con rotación (`docs/runbooks/rotacion-claves.md`). Cifrado en tránsito (HTTPS) y en reposo según el proveedor de base de datos.
- **Archivos** en buckets con carpeta por ONG y política por prefijo; enlaces firmados de corta duración.
- **Auditoría** de acciones de plataforma en un registro de solo agregar, sin datos personales en los metadatos.
- **Alertas** de eventos de aislamiento y de integraciones.
- **Respaldo:** hoy interino y manual (`docs/runbooks/backup-restore.md`); con el plan gratuito de Supabase no hay respaldos automáticos y no se cargan datos reales de salud hasta pasar al plan con respaldos. `[frecuencia y retención de respaldos: a definir]`
- Restauración por ONG ensayada en procedimiento (`docs/runbooks/restore-por-ong.md`).

## 6. Incidentes de seguridad

MiONG avisará a la ONG, sin demora indebida, de todo incidente que afecte o pueda afectar a sus datos personales, con: naturaleza del incidente, datos y personas afectadas (aproximado), fecha y duración, medidas tomadas y contacto. Procedimiento interno: `docs/runbooks/incidente-aislamiento.md`.

`[Plazo máximo para avisar a la ONG, plazo y contenido de la notificación a la autoridad y a las personas, y quién notifica: a confirmar con el asesor (§22.A.5). El equipo técnico trabaja provisoriamente con 72 horas como referencia de buenas prácticas, que NO es un plazo legal confirmado.]`

## 7. Retención, devolución y borrado

- **Durante el servicio:** la ONG puede exportar sus datos (ZIP con una planilla CSV por tabla y los archivos de sus buckets; no incluye columnas de claves, hashes ni secretos).
- **Baja o cancelación:** la ONG se cancela y sus datos se **conservan 90 días** (retención por defecto) para poder exportarlos o reactivar el servicio. Vencido el plazo, un proceso automático diario **borra** todas las filas de la ONG, sus archivos, sus dominios, sus credenciales y los usuarios de Auth de la ONG, en una operación que se deshace entera si falla (constancia: conteos por tabla en el registro de auditoría).
- **Lo que el borrado no alcanza (declarado a propósito):**
  - El **registro de auditoría de plataforma** (`platform_audit_log`) y las **alertas** se conservan; no llevan datos personales en sus metadatos.
  - **`auth.audit_log_entries`** (registro interno del servicio de autenticación de Supabase) **conserva los emails de los usuarios** aunque sus cuentas se borren, y no es borrable desde la plataforma. Debe informarse a la ONG y evaluarse con el asesor (§22.A.6).
  - **Respaldos** ya tomados hasta que venza su propia retención `[a definir]`.
  - El **slug** de la ONG queda reservado.
- Conflictos entre supresión y conservación obligatoria (historia clínica, dispensas, finanzas): la ONG, como responsable, decide con el asesor `[plazos por tipo de dato: a definir]`; MiONG no borra antes de los 90 días salvo instrucción expresa y vía de excepción acordada.

## 8. Transferencias internacionales

Los subencargados del punto 4 alojan datos fuera de la Argentina. `[Régimen aplicable, cláusulas modelo vigentes y necesidad de consentimiento adicional: a confirmar con el asesor (§22.A.4).]`

## 9. Responsabilidad, vigencia y jurisdicción

`[Límites de responsabilidad, niveles de servicio, vigencia, resolución y jurisdicción: a definir junto con los términos y condiciones de MiONG con la ONG (§22.12).]`

## Preguntas abiertas para el asesor

Pendiente de decisión **P6** (revisión legal con abogado especializado, spec §22):

1. ¿El esquema responsable (ONG) y encargado (MiONG) es el correcto para este producto, o MiONG tiene algún carácter de responsable por sus propios fines (métricas, soporte, facturación)?
2. Plazos y contenido de la notificación de incidentes a la ONG, a la autoridad y a las personas (§22.A.5).
3. Régimen de transferencia internacional y cláusulas aplicables a Supabase, Vercel, Resend, Meta y el proveedor de IA; si hace falta consentimiento adicional (§22.A.4).
4. Retención: 90 días tras la baja, retención del log de auditoría y de los respaldos, y supresión frente a conservación obligatoria de historia clínica (Ley 26.529) y dispensas (§22.A.6, B.9, B.11).
5. `auth.audit_log_entries` conserva emails tras la purga y no es borrable: ¿es aceptable, hay que informarlo a las personas, o hay que cambiar de proveedor o de configuración?
6. Menores de edad y representantes: el producto no tiene un flujo específico para ellos; ¿se admiten? (§22.A.7).
7. Responsabilidad de MiONG como proveedor de software para el rubro cannábico/REPROCANN (Ley 27.350) y riesgos con las políticas de Meta sobre el contenido (§22.B.8, D.16).
8. Quién firma y por qué canal; si la aceptación electrónica de los términos alcanza.
