# Finanzas del club — Fase 1 (Caja y cuotas) y Fase 2 (Insumos y compras)

Estado: borrador para aprobación. Solo admin ve y usa este módulo.

## Decisiones del cliente

- Los socios pagan una cuota fija mensual.
- Hay tres cajas: Efectivo, Banco y MercadoPago. No hay arqueo diario.
- Finanzas lo ve solo el rol admin.
- Insumos: solo stock y compras. No hay costos por lote de cultivo.
- Quedan fuera: presupuesto, conciliación bancaria, reportes de ONG, costos de cultivo.

## Qué ya existe

La tabla `members` ya tiene `fee_amount`, `fee_period`, `next_due_date` y `last_payment_at`. La Fase 1 reutiliza esos campos y no crea un segundo lugar donde guardar la cuota.

## Fase 1 — Caja y cuotas

### Caja
- Tabla `finance_accounts`: tres cajas fijas (Efectivo, Banco, MercadoPago) con su saldo inicial.
- Tabla `finance_movements`: `id`, `account_id`, `kind` (ingreso | egreso | transferencia), `amount` (> 0), `category_id`, `occurred_on`, `description`, `member_id` (opcional), `purchase_id` (opcional), `transfer_group_id` (para pares de transferencia entre cajas), `created_by`, `created_at`.
- Tabla `finance_categories`: categorías editables por el admin (ej.: Cuotas, Alquiler, Servicios, Honorarios, Insumos, Otros), con tipo ingreso o egreso.
- Los movimientos son inmutables. Un error se corrige con un movimiento de ajuste, no editando ni borrando. Así hay auditoría real.
- Una transferencia entre cajas genera dos movimientos ligados, uno de salida y otro de entrada.
- Pantalla `/admin/finanzas`: saldo por caja, saldo total, movimientos del mes con filtros (caja, categoría, tipo, fechas), botón «Nuevo movimiento».

### Cuotas de socios
- Tabla `member_payments`: `member_id`, `period` (mes, formato `YYYY-MM`), `amount`, `movement_id` (el ingreso en caja), `paid_at`. Restricción única en (`member_id`, `period`) para no cobrar dos veces el mismo mes.
- Registrar un pago crea en una sola operación el pago, el ingreso en caja y la actualización de `last_payment_at` y `next_due_date` del socio.
- Vista «Cuotas»: lista de socios activos con estado del mes (al día, vence pronto, en mora) y botón «Registrar pago» con elección de caja.
- Mora: socio activo cuyo `next_due_date` ya pasó. No se bloquea nada automáticamente; solo se muestra.
- Recordatorios por el bot: fuera de esta fase. Se puede agregar después sobre la vista de mora.

## Fase 2 — Insumos y compras

- Tabla `suppliers`: nombre, contacto, notas.
- Tabla `supplies`: nombre, unidad (kg, litros, unidades), `stock_min`, `stock_current`, activo.
- Tabla `purchases`: proveedor, fecha, caja desde la que se pagó, total, comprobante (archivo adjunto en Storage privado), notas.
- Tabla `purchase_items`: compra, insumo, cantidad, precio unitario.
- Tabla `stock_movements`: insumo, cantidad (positiva entra, negativa sale), motivo (compra | consumo | ajuste), nota, fecha.
- Registrar una compra crea los ítems, suma stock, y genera el egreso en Caja con categoría Insumos. Todo en una sola operación.
- Consumo y ajuste de stock se cargan a mano desde la ficha del insumo.
- Pantalla `/admin/finanzas/insumos`: lista con stock actual y alerta cuando está por debajo del mínimo.
- Pantalla `/admin/finanzas/compras`: historial de compras y alta de compra.

## Seguridad

- Cada tabla nueva lleva RLS activado y policies que solo permiten acceso a quien es admin (helper `is_admin()` que ya existe en la migración 0002).
- Las operaciones que tocan varias tablas (pago de cuota, compra, transferencia) van como funciones SQL transaccionales, para que nunca quede un pago sin su movimiento de caja.
- Los server actions validan con `requireRole("admin")`.
- Los comprobantes van en un bucket privado y se sirven con URL firmada.

## Navegación

Entrada «Finanzas» en el menú del admin, visible solo para admin, con pestañas: Caja, Cuotas, Insumos, Compras.

## Fuera de alcance

Presupuesto, proyecciones, conciliación bancaria, costos por lote, reportes de rendición, recordatorios automáticos de mora.

## Orden de implementación

1. Migración de Fase 1 y funciones SQL, con pruebas.
2. Pantallas de Caja y Cuotas.
3. Migración de Fase 2 y funciones SQL, con pruebas.
4. Pantallas de Insumos y Compras.
5. Entrada en el menú y revisión de permisos.

## Ajustes hechos durante la implementación

- Transferencias: se guardan como dos movimientos (egreso + ingreso) con el mismo `transfer_group_id`. `kind` solo admite `ingreso` o `egreso`.
- Stock: no se guarda un `stock_current`. Se calcula sumando `stock_movements` en la vista `supply_stock`, así nunca puede quedar desfasado.
- Las compras y sus ítems también son inmutables, igual que los movimientos de caja.
- Los comprobantes se suben desde el servidor (solo admin) al bucket privado `finance-receipts` y se abren con una URL firmada de 5 minutos.
- Migraciones: `0021_finanzas_caja_cuotas.sql` y `0022_finanzas_insumos_compras.sql`.
