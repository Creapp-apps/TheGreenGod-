# Módulo contable (Tesorería) — diseño

Fecha: 2026-12-19 · Estado: borrador para aprobación · Rol principal: `tesoreria` (también presidente/administración)

## Intención

La reunión con el estudio contable pidió un módulo completo para que Tesorería lleve el control económico de la ONG: facturación ARCA de membresías, MercadoPago y BBVA unificados (con discriminación digital / retiro en sede), reportes de caja, últimas operaciones, métricas, subdiario de ventas, mapa de calor de pedidos, jurisdicción de compra, imputación contable y categorías de ingresos/egresos, donaciones y un bot que traiga lo cargado en ARCA.

El porqué de fondo (palabras del usuario): **cablear todo correctamente, con la información cruzada y relacionada** entre socios, comprobantes, pedidos, turnos y caja. Es un prototipo: se valida con resultados de pruebas iniciales, así que cada fase debe poder probarse sola con datos reales.

## Qué existe hoy (base sobre la que se construye)

- `/admin/finanzas`: Caja, Cuotas, Insumos/compras. Rol `tesoreria` ya existe (home `/admin/finanzas`).
- `finance_accounts` (`efectivo`, `banco`, `mercadopago`; **`kind` es único**: no admite dos cuentas MercadoPago), `finance_categories`, `finance_movements` (inmutables: trigger impide update/delete; se corrige con ajuste), `member_payments` (cuota por período, atada a un movimiento).
- El «Canon pagado» del legajo crea movimiento de caja. Las cuotas también.
- **Hueco central:** el pago de un **pedido** (`patient_orders`, estado `pago_verificado`), la seña/pago de un **turno** (`appointments` con comprobante, 0073) y la compra de **insumos** viven aparte o no llegan a caja de forma garantizada. El comprobante (`proof_check`: monto/fecha leídos por IA) no se cruza con ningún movimiento.
- Sin datos fiscales (CUIT, condición IVA, punto de venta, certificado), sin facturas, sin donaciones, sin conciliación bancaria.
- `members` tiene `address` y `province` (texto libre); `patient_orders` tiene `delivery` (retiro/envío) y `delivery_address`.

## Objetivos

1. **Libro único**: todo ingreso y egreso real de la ONG es un movimiento de caja con su origen (pedido, cuota, canon, turno, donación, compra, manual, extracto), su medio/cuenta, su canal, su categoría e imputación, y el socio asociado.
2. Cruce verificable: desde un pedido se llega a su movimiento, al comprobante, a la línea del extracto y (fase 3) a la factura; y viceversa.
3. Reportes y métricas que salgan de ese libro, sin segundas fuentes de verdad.
4. Facturación automática ARCA y subdiario de ventas, cuando el estudio defina qué se factura.

## No-objetivos / anti-objetivos

- No scrapear ARCA con clave fiscal en esta etapa (guardar credenciales fiscales + fragilidad). Se evalúa en fase 3 con alternativas oficiales.
- No integrar APIs bancarias (BBVA) ni la API de MercadoPago en fase 1: se importan extractos CSV.
- No reescribir Caja/Cuotas/Insumos: se extienden.
- Anti-objetivo: números que no cierran. Mejor un dato faltante marcado («sin imputar», «sin conciliar») que uno inventado.
- Anti-objetivo: exponer ubicación o datos de salud por socio. El mapa es **agregado** (provincia/localidad, con mínimo de casos por celda); nunca puntos individuales.

## Restricciones

- Multi-tenant: toda tabla nueva con `tenant_id`, política `tenant_isolation` restrictiva, trigger `forbid_tenant_change`, grants a `tenant_service` solo lo necesario (patrón de 0090/0100). La ONG sale solo del contexto (`getTenantDb`/`getOngTenant`), nunca de parámetros.
- Movimientos inmutables: correcciones y devoluciones son movimientos de reversa que referencian al original. Lo que se agrega después (conciliación, factura) va en tablas aparte con FK al movimiento, no editando la fila.
- Las migraciones siguen la numeración (próxima 0101; 0099/0100 de otra rama pueden estar sin aplicar: coordinar antes de aplicar).
- Permisos: nuevo permiso `contabilidad` (presidente, administración, tesorería). Tesorería sigue en solo lectura sobre socios.
- Español es-AR en toda la UI. Tests focalizados; el aislamiento entre ONG lo prueba el usuario a mano.

## Enfoques considerados

- **A. Libro único primero, lectura después, fiscal al final (elegido).** Se prueba con datos reales desde el inicio y no depende de decisiones fiscales. Costo: la factura llega última.
- B. Facturación primero. Depende de CUIT, certificado y decisión del contador, y no tendría de dónde leer los pagos: se rehace.
- C. Reportes sobre datos actuales. Rápido pero engañoso: los pedidos pagados no están en caja.

El usuario eligió A como prioridad y luego B y C, con todo cruzado.

## Diseño

### Fase 1 — Libro único

**1a. Cuentas, canal, categorías, imputación**
- `finance_accounts`: quitar la unicidad de `kind`; agregar `channel` (`digital` | `sede` | null), `institution` (texto: «BBVA», «MercadoPago»), `active`. Cuentas iniciales: Efectivo (sede), BBVA (banco), MercadoPago digital, MercadoPago sede. Configurables por Tesorería.
- `finance_movements` (columnas nuevas, nullables, solo en el insert): `source_type` (`pedido|cuota|canon|donacion|compra|manual|extracto|reversa`), `source_id`, `payment_method` (`transferencia|efectivo|mercadopago_qr|otro`), `delivery_mode` (`envio|retiro`), `received_by` (quién recibió el pago), `channel` (derivado: `digital` si entró por transferencia adelantada, `sede` si se cobró presencialmente), `jurisdiction` (provincia/localidad de quien paga, copiada al momento), `accounting_account_id`. Índice único parcial `(tenant_id, source_type, source_id)` para que un origen no genere dos movimientos (idempotencia).
- Imputación: tabla `accounting_accounts` (código, nombre, tipo ingreso/egreso/otro, activa) sembrada con un plan mínimo que el estudio ajusta. `finance_categories` gana `accounting_account_id` por defecto; el movimiento puede imputarse distinto. Pendiente de definir con el estudio: el plan de cuentas real.
- Categorías nuevas de sistema: «Pedidos (dispensa)», «Donaciones», «Devoluciones». No hay categoría de consultas: no son ingreso de la ONG.
- Plan de cuentas inicial (borrador nuestro, el estudio lo pule): Ingresos — Cuotas de socios, Canon de ingreso, Dispensa (pedidos), Donaciones, Otros ingresos. Egresos — Insumos de cultivo, Alquiler, Servicios, Honorarios profesionales, Sueldos y cargas sociales, Impuestos y tasas, Gastos bancarios y comisiones, Logística y envíos, Otros egresos. Otros — Devoluciones, Ajustes (+/−).

**1b. Cablear los orígenes (cada uno vía RPC transaccional: cambio de estado + movimiento en una sola operación, o ninguno)**
- **Pedido, dos caminos de cobro** (reglas del negocio):
  - *Transferencia adelantada* (obligatoria en **envío**; en **retiro** por confianza/regularidad): al pasar a `pago_verificado`, quien verifica elige la cuenta (BBVA o MercadoPago; se recuerda la última). Canal `digital`.
  - *Pago en sede* (solo **retiro**): el pedido llega sin comprobante; el personal que atiende al paciente registra el cobro al entregar: medio (efectivo, MercadoPago QR/posnet, otro) y cuenta de la sede. Queda `received_by`. Canal `sede`. Este registro lo puede hacer cualquier rol que atienda en sede (no solo Tesorería); el flujo de estados actual ya lo permite (`confirmarRetiro` deja el retiro sin comprobante en `pago_por_verificar`): solo cambia que al marcarlo `pago_verificado` se registra el cobro.
  - Ambos crean el ingreso con `source_type='pedido'`, `member_id`, `delivery_mode`, jurisdicción (provincia/localidad del envío, o la del socio si es retiro). Con transferencia se compara el monto del comprobante (`proof_check`) con el total y se marca la diferencia. Si el pedido luego se rechaza o devuelve, se crea la reversa referenciando al original.
- **Consultas médicas: fuera del libro.** Las cobra el profesional directamente; no son ingreso ni egreso de la ONG. Quedan sin movimiento (a lo sumo se conserva el comprobante del turno como hoy).
- **Cuota y canon**: se les agrega `source_type`/`source_id` (hoy ya generan movimiento).
- **Compras de insumos**: ídem, egreso con proveedor.
- **Donaciones**: tabla `donations` (donante socio opcional o nombre/DNI/CUIT libre, monto, cuenta, destino/campaña opcional, número de recibo interno, `movement_id`). Alta por Tesorería con recibo PDF. Un enlace público de donación (checkout) queda para fase 3.
- **Backfill** de pedidos ya verificados a movimientos, con ensayo previo (dry run) y marca `source_type` para distinguirlos. Son pocos datos (prototipo).

**1c. Extractos y conciliación**
- Importación CSV de BBVA y de MercadoPago a `statement_lines` (cuenta, fecha, descripción, monto, referencia, hash para no duplicar). Tabla `reconciliations` (línea ↔ movimiento, quién y cuándo).
- Sugerencia automática: monto exacto y fecha ±3 días, apoyada en el monto/fecha leídos del comprobante. Líneas sin pareja: botón «crear movimiento» con categoría. Reglas simples palabra→categoría para egresos repetidos.
- Indicadores: movimientos sin conciliar, líneas sin movimiento, diferencias.

### Fase 2 — Lectura sobre el libro

- Tablero de métricas: ingresos/egresos por período, por cuenta, por canal (digital/sede), por categoría, por origen; ticket promedio; cuotas al día vs morosas; donaciones.
- Reporte por medio de ingreso: transferencia anticipada (BBVA / MercadoPago) vs cobro en sede, y por modo de entrega (envío / retiro).
- Reporte de movimientos de caja (filtros + exportar CSV/XLSX) y «Últimas operaciones» con acceso directo al pedido/socio/comprobante de origen.
- Mapa de calor por provincia y localidad desde la jurisdicción guardada; mínimo de casos por celda; sin geocodificación externa en esta fase.
- Subdiario de ventas interno (sobre movimientos de ingreso, con imputación), exportable. En fase 3 pasa a leer facturas.

### Fase 3 — Fiscal

- `tenant_fiscal`: CUIT, razón social, condición IVA, punto de venta, certificado y clave privada cifrados (nunca en el cliente).
- Alcance: **se factura todo lo cobrado**: membresías (cuotas y canon) y pedidos. Cada movimiento facturable nace con estado `pendiente de facturar`; las facturas se emiten desde esa cola. Antes de tener punto de venta, todo se acumula en la cola y se prueba contra el ambiente de homologación de ARCA.
- El trámite del **punto de venta** (alta y vinculación en ARCA, con los datos de la ONG) está pendiente y lo hace el usuario aparte: hasta entonces no se emite en producción. ARCA limita cuán atrás se puede fechar una factura, así que conviene tener el punto de venta antes de que la cola crezca; el estudio confirma el plazo.
- El **tipo de comprobante** (A/B/C/E, o recibo) depende de la condición frente al IVA de la ONG, que todavía no la tenemos: la pregunta pasa al estudio.
- `invoices`: tipo, número, CAE y vencimiento, receptor, importes, `movement_id`, estado. Emisión por WSFE, **homologación antes que producción**, ejecución en un worker con reintentos idempotentes. Quién y qué se factura lo define el estudio (pregunta 3).
- Subdiario de ventas desde facturas, con conciliación contra movimientos (facturado vs cobrado).
- Lectura de lo cargado en ARCA: primero importación manual del CSV de «Mis Comprobantes» (compras) para imputar gastos; el bot/scraper solo si el estudio lo requiere y con una vía oficial.

## Decisiones del usuario

- Se prioriza A; luego B y C. Todo cruzado y relacionado.
- Consultas médicas: 100% ingreso del profesional, fuera del libro de la ONG.
- «Digital vs sede» es el medio por el que entró la plata y a la vez el modo de entrega: transferencia adelantada = envío; retiro en sede = transferencia adelantada (confianza/regularidad) o pago en sede. El pago en sede lo carga el personal que recibe al paciente.
- Se factura todo: membresías y pedidos. La ONG tiene CUIT; el punto de venta se tramita después en ARCA con los datos de la ONG.
- Plan de cuentas: lo arrancamos nosotros (borrador en 1a) y lo pule el estudio.

## Decisiones mías (a revisar)

- Extractos por CSV en vez de APIs en fase 1.
- Mapa agregado por provincia/localidad, sin puntos individuales.
- Backfill de pedidos con dry run.
- Un solo permiso `contabilidad`.

## Preguntas abiertas (para el estudio, no frenan la fase 1 ni la 2)

1. Condición de la ONG frente al IVA y tipo de comprobante a emitir por membresías y por pedidos (o recibo).
2. Plazo máximo de fechado retroactivo de facturas una vez creado el punto de venta.
3. Revisión del plan de cuentas borrador.

## A cargo del constructor

Nombres exactos de columnas/RPC, orden de migraciones, formato de los CSV (se ajusta con extractos reales de BBVA y MercadoPago), diseño de pantallas, tests.
