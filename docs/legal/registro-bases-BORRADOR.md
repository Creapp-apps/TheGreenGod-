# Registro de bases de datos personales — inventario por ONG

> **BORRADOR para revisión del asesor legal, no es asesoramiento.**
> Inventario técnico para preparar la inscripción ante la AAIP (Ley 25.326), del checklist de la spec §22.A.3. No dice si corresponde inscribir ni cómo: eso lo define el asesor. Fuente: el esquema de la base (`supabase/migrations/`) y el detalle de las tablas con `tenant_id`.

## Quién inscribe

- **Cada ONG** es la responsable de las bases de sus socios, pacientes y contactos y la que inscribe (`[a confirmar con el asesor]`).
- **MiONG** actúa como encargado; no es titular de las bases de las ONG. `[Si MiONG debe inscribir algo propio (datos de administradores de ONG, facturación, superadmin de plataforma): a confirmar.]`
- El inventario es el mismo para todas las ONG porque comparten el esquema; cada ONG tiene sus propias filas, aisladas de las demás.

## Inventario por tabla

Sensibilidad: **S** = dato sensible (salud o vida privada) o que permite inferirlo; **P** = personal no sensible; **N** = no personal (operativo).

| Tabla | Contenido | Datos personales | Sens. | Finalidad |
|---|---|---|---|---|
| `members` | Socios | nombre, apellido, DNI, fecha de nacimiento, domicilio, provincia, estado de cuota, cultivo activo | S (la condición de socio de una ONG cannábica revela salud) | Gestión de socios y cuotas |
| `contacts` | Contactos | nombre, teléfono, email | P | Contacto y atención |
| `leads`, `lead_events` | Aspirantes y su historia | DNI, edad, domicilio, localidad, provincia, médico tratante y matrícula, **diagnóstico**, número de trámite, código de vinculación, declaración jurada firmada (texto, hash) | **S** | Evaluación y alta de nuevos socios |
| `reprocann_cases`, `case_events` | Expedientes REPROCANN | estado, código de vinculación, vencimiento, credencial, motivo de rechazo, notas | **S** | Seguimiento de la inscripción REPROCANN |
| `appointments`, `doctors`, `doctor_availability`, `doctor_time_off` | Turnos y médicos | vínculo paciente-médico, fecha, estado, notas, arancel; de médicos: nombre, matrícula, REFEPS, especialidad | S (turnos médicos) / P | Agenda de consultas |
| `consents` | Consentimientos | contacto, tipo, versión del texto, fecha | P | Constancia de consentimiento |
| `dispensations`, `strains`, `stock_movements`, `supplies`, `suppliers` | Dispensario y stock | quién recibió qué y cuánto (nombre, DNI, producto, cantidad, nota), ticket, anulaciones; catálogo y stock (no personales) | **S** (dispensas) / N | Trazabilidad de dispensas y stock |
| `member_payments`, `finance_movements`, `finance_accounts`, `finance_categories`, `purchases` | Finanzas | pagos de cuotas por socio, movimientos, comprobantes | P | Contabilidad de la ONG |
| `conversations`, `messages` | Bandeja de WhatsApp e Instagram | teléfono o identificador de la red, nombre de perfil, contenido de mensajes (puede incluir salud), medios | **S** (contenido) / P | Atención al contacto y bot |
| `asociacion_borradores` | Borradores de solicitud de asociación | datos cargados por la persona, hash del token | S | Alta de socios por enlace |
| `public_submissions` | Intentos del formulario público | hash de IP y de identidad (no el dato en claro) | P (seudonimizado) | Límite de intentos y antiabuso |
| `profiles`, `tenant_users` | Usuarios de la ONG | nombre, rol, email de ingreso y alias interno, estado | P | Acceso al sistema |
| `password_resets`, `login_throttle` | Seguridad de acceso | hash de tokens; intentos por ONG, email e IP | P | Seguridad |
| `org_documents` | Documentos de la ONG | archivos subidos (estatutos, etc.) | N o P según el archivo | Documentación institucional |
| `business_settings`, `tenant_branding`, `tenant_domains` | Configuración y marca | datos institucionales de la ONG (razón social, CUIT, contacto) | N | Configuración |
| `tenant_integrations`, `tenant_usage_daily`, `tenant_limits` | Integraciones y consumo | credenciales de Meta cifradas, contadores | N (secretos) | Operación del servicio |
| `tenant_counters`, `tenant_slug_redirects`, `support_access_*` | Operativas | contadores, redirecciones, habilitación y concesiones de soporte | N | Operación |
| `platform_audit_log`, `platform_alerts` | Plataforma (no son de la ONG, sobreviven a la purga) | sin datos personales en los metadatos | N | Auditoría y alertas |

Archivos en Storage (carpeta por ONG): fotos de médicos y de genéticas, imágenes de la portada, documentos de la ONG (`org-documents`) y comprobantes (`finance-receipts`), y exportaciones de plataforma (`platform-exports`). Pueden contener datos personales y de salud según lo que cargue la ONG.

## Datos de otros sistemas fuera de las tablas

- Autenticación (Supabase Auth): email de ingreso (alias interno para el login por ONG), hash de contraseña, factores TOTP. `auth.audit_log_entries` **conserva emails tras la purga** (ver el DPA).
- Registros de Vercel (logs de acceso y de errores): sin datos de negocio por diseño; retención según el plan de Vercel.
- Correos (Resend) y mensajería (Meta): ver subencargados en el DPA.

## Menores de edad

La base tiene fecha de nacimiento y edad, pero ninguna tabla o flujo específico para menores o sus representantes. `[A decidir con el asesor si el producto los admite y cómo (§22.A.7).]`

## Plazos de conservación (a definir)

Retención por tipo de dato (historia clínica, dispensas, finanzas, mensajes), retención de 90 días tras la baja de la ONG y retención del log de auditoría: `[a definir con el asesor, §22.A.6]`.

## Preguntas abiertas para el asesor

Pendiente de decisión **P6** (revisión legal con abogado especializado, spec §22):

1. ¿Cada ONG debe inscribir una o varias bases (socios, pacientes, mensajería), y en qué categoría de dato sensible? ¿MiONG debe inscribir algo propio?
2. ¿Qué información de este inventario se vuelca en el formulario de inscripción y cada cuánto se actualiza?
3. Finalidad declarada para cada base y cesiones previstas (médicos, subencargados).
4. ¿La condición de socio de una ONG cannábica y el contenido de los mensajes se tratan como datos de salud sensibles? (este borrador los marca como sensibles por precaución).
5. Plazos de conservación por tipo de dato y su conflicto con la supresión (Ley 26.529, dispensas, finanzas).
6. ¿Hace falta consentimiento adicional para el uso del bot con IA y para la mensajería (opt-out)? (§22.C.15).
7. Menores y representantes.
