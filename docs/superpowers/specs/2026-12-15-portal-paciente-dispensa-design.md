# Portal del paciente y pedido de dispensa — diseño

Fecha: 2026-12-15 · Estado: pendiente de aprobación

## Intención

El socio/paciente (ya dado de alta) entra a un espacio privado con tres iconos grandes: **Dispensarme**, **Mis datos**, **Salir**. «Dispensarme» abre un chat simulado, guiado solo con opciones cerradas, que lleva de la bienvenida al catálogo, la cantidad, la orden de dispensa en PDF, el pago y el comprobante. Al finalizar, el equipo recibe el pedido al instante en una sección nueva del sidebar: **Pedidos**.

## Decisiones (confirmadas)

- **Acceso:** DNI + código de 6 dígitos por WhatsApp al teléfono registrado del socio. Solo entran socios dados de alta (activos).
- **Precio:** uno por genética (`price_per_gram` en `strains`, se carga en el catálogo del admin).
- **Límites:** sin tope de cantidad por ahora; el equipo revisa cada pedido.
- La ruta es `/paciente` (`/portal` ya es el cupo de ingreso del lanzamiento).

## Fuera de alcance (esta fase)

Tope mensual por paciente, pago online automático, stock descontado automáticamente, chat de texto libre / IA.

## Experiencia

### Ingreso
`/paciente`: campo DNI → «Te mandamos un código por WhatsApp» → 6 dígitos → sesión corta (cookie httpOnly firmada, 30 min de inactividad). Mensajes de error iguales exista o no el DNI (no revela quién es socio). Límite de intentos por DNI e IP; el código vence a los 10 min y es de un solo uso.

### Inicio
Tres iconos grandes, sin nada más. «Salir» cierra la sesión.

### Dispensarme (chat guiado)
Sin campo de texto: cada turno del bot trae botones, tarjetas o selector. Siempre hay «Volver» y «Empezar de nuevo».

1. «¡Hola {nombre}! Espero que estés muy bien 🌿» (nombre desde `members`). → `Ver catálogo`.
2. **Catálogo**: tarjetas con foto, nombre y tipo (solo genéticas publicadas y no `unavailable`).
3. **Detalle**: fotos, descripción, THC/CBD, efectos, sabores, «El valor es de $X el gramo». Selector de cantidad (1 · 2 · 5 · 10 g y +/−).
4. `Agregar al pedido` → `Sumar otra genética` / `Terminar mi pedido`.
5. **Resumen**: ítems, cantidades, total. `Confirmar` / `Cambiar`.
6. Al confirmar se crea el pedido y la **orden de dispensa (PDF)** con la marca de la ONG: N° de orden, paciente, DNI, ítems, total, fecha. `Ver PDF`.
7. **Pago** (pantalla propia, automática): total, datos de pago de la ONG (alias/CBU/titular, desde Ajustes) y componente drag-and-drop del comprobante (mismo de turnos: `payment-proof`, tipo por bytes, tope de tamaño).
8. `Finalizar` → «¡Recibimos tu pedido!». Estado `Pago por verificar`.

### Mis datos
Solo lectura: nombre, DNI, teléfono, email, N° de legajo, REPROCANN (vencimiento). Sin edición (cualquier cambio pasa por el equipo).

### Pedidos (admin)
Nuevo ítem del sidebar (permiso nuevo `pedidos`). Lista con estado, paciente, total, hora. Detalle: ítems, PDF de la orden, comprobante, y acciones `Pago verificado` → `Preparado` → `Entregado` (al entregar se registra la dispensa real en `dispensations`) o `Rechazar` con motivo. Push inmediato al crearse (kind nuevo `pedido`).

## Datos (migración `0090`)

- `strains.price_per_gram numeric(12,2) null` (sin precio ⇒ no se puede pedir; no aparece en el chat).
- `patient_orders`: `id`, `tenant_id`, `order_number` (correlativo por ONG), `member_id`, `status` (`borrador`, `pago_por_verificar`, `pago_verificado`, `preparado`, `entregado`, `rechazado`), `total`, `proof_file`, `proof_name`, `created_at`, `submitted_at`, `reviewed_by`, `reject_reason`.
- `patient_order_items`: `order_id`, `strain_id`, `strain_name` (copia), `unit_price` (copia al momento), `quantity`.
- `patient_login_codes`: `tenant_id`, `member_id`, `code_hash`, `expires_at`, `used_at`, `attempts`.
- RLS por tenant como el resto; el paciente nunca habla con Supabase directo: todo por server actions que validan la sesión del paciente y filtran por su `member_id`.

## Seguridad

- Precios y total siempre se recalculan en el servidor desde `strains`; el navegador solo manda `strain_id` y cantidad (entero/decimal acotado).
- Un paciente solo ve y toca sus pedidos; el comprobante se sube con nombre generado por el servidor, tipo detectado por bytes.
- Una sola orden `borrador` abierta por paciente; reintentar no duplica.
- Código de acceso guardado como hash, comparación en tiempo constante.

## Dependencias y riesgos

- **WhatsApp fuera de ventana de 24 h:** el envío del código necesita una plantilla de Meta aprobada (`sendTemplateForTenant` ya existe). Hasta que esté aprobada, respaldo: código por email (`mail/`). Hay que pedir la plantilla ya.
- Datos de pago de la ONG: hoy no hay campos de alias/CBU en Ajustes → se agregan en «Datos legales» o una sección «Cobros».
- El PDF de la orden reutiliza el estilo de `dispensario/ticket-pdf.ts` (marca, `winAnsiSafe`).

## Etapas

1. Datos + acceso (código, sesión) + Inicio y Mis datos.
2. Catálogo, detalle, carrito y orden PDF (precio por genética en el admin).
3. Pago + comprobante + Finalizar + sección «Pedidos» y push.
4. Estados de Pedidos y registro de la dispensa al entregar.
