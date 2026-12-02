# Pendiente: aprobación del trámite en Meta

Estado al 2026-12-01. Retomar cuando el dominio `thegreengod.com.ar` esté aprobado.

## Qué funciona hoy (en producción, main)
- **WhatsApp**: bot con botones (asociación + firma por link, turnos en el chat, guías, consultas, inactividad). Número real. App publicada. Token de usuario del sistema permanente.
- **Instagram (@thegreen.god)**: conectado a la Página y al portfolio `4093311950972504`. El bot responde, **pero vía sondeo**:
  la tarea `/api/cron/instagram-sync` consulta la API cada minuto (demora de hasta ~1 min). El webhook de Meta
  está registrado pero Meta no entrega los eventos mientras la app no tenga acceso avanzado.
  - Solo reciben respuesta cuentas con rol en la app (hoy: `sebaa.maza` como Evaluador de Instagram).
- Acceso al admin cambiado a `thegreengodsalud@gmail.com` (cambiar la contraseña al salir de pruebas).

## Identificadores (no secretos)
App `1465700778391082` · Portfolio `4093311950972504` · Página `1437082586163496` · IG `17841418777758771` (@thegreen.god)
Variables en Vercel/.env.local: `META_GRAPH_TOKEN`, `META_APP_SECRET`, `META_VERIFY_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `IG_USER_ID`, `PAGE_ID`, `SITE_URL`, `CRON_SECRET`.
Token del usuario del sistema `bot-green-god` con: whatsapp_business_management/messaging, instagram_basic, instagram_manage_messages, pages_show_list, pages_read_engagement, business_management.

## Estado de la verificación del negocio (2026-12-01)
Meta ya muestra **"Cumple los requisitos para la verificación"** (caso de uso: "La app requiere acceso a los permisos en Meta for Developers",
botón *Iniciar verificación*). **No se inició**: se deja para después, a la espera del dominio.
Al iniciarla tener a mano:
- Datos legales exactos de la ONG (razón social, domicilio, CUIT, teléfono), idénticos a los documentos.
- Documento de existencia legal (estatuto, constancia de AFIP o personería jurídica) y un documento con nombre y dirección.
- Sitio web y mail con el dominio propio; mostrar nombre, dirección y teléfono en el sitio (Meta los cruza).
- Usar el nombre legal tal cual figura en los documentos. No enviar con `vercel.app`: esperar al dominio.

## Pasos pendientes (en orden)
1. **Dominio oficial** `thegreengod.com.ar` aprobado → crear mail con ese dominio.
2. Actualizar `SITE_URL` en Vercel (producción) y en `.env.local`, y las URLs de Meta (sitio web, privacidad, términos, eliminación de datos) en Configuración de la app.
3. **Verificación del negocio** (portfolio hoy `not_verified`): razón social, CUIT/constancia de AFIP, estatuto de la ONG, dirección, teléfono, dominio y mail propios.
4. Ícono de la app 1024×1024, categoría y email de contacto en Configuración de la app.
5. Grabar el video según `docs/meta-app-review.md` y **enviar la App Review** de: instagram_manage_messages, instagram_basic, pages_show_list, pages_read_engagement, business_management (textos listos en ese archivo).
6. Crear un usuario admin de prueba para el revisor (no usar el real).
7. Cuando Meta apruebe y el webhook entregue mensajes: poner `IG_POLLING=off` en Vercel para apagar el sondeo.

## Otros pendientes del proyecto
- Datos de prueba en Ajustes antes de la primera firma real: domicilio legal, provincia, N.º de REPROCANN, teléfono de contacto (aparecen en la declaración jurada).
- Mejora opcional: bajar la demora del sondeo de Instagram a ~5 s (la tarea hace varias consultas dentro del minuto).
- Plantillas de WhatsApp (mensajes fuera de las 24 h), preguntas frecuentes con IA (hoy sin credenciales de IA), identificación y "mis turnos", audios/fotos/documentos.
