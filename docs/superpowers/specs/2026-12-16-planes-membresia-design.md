# Planes y membresías en la dispensa del paciente — diseño

Fecha: 2026-12-16 · Estado: pendiente de aprobación · Tamaño: proyecto (se entrega en 3 PRs)

## Intención y por qué

Hoy el paciente arma un carrito libre: elige genéticas, gramos (hasta 40 g por línea) y ve el **precio por gramo** de cada una; el pedido mínimo es de $200.000. Eso se siente como un dispensario libre y, además, comunicar «a $X el gramo» no es lo que una ONG puede ofrecer dentro del marco legal.

Lo que se quiere: que el paciente acceda a su medicina de forma **legal y transparente**, eligiendo según su tratamiento y su alcance económico un **plan / membresía mensual fija** (cuota por mes que cubre una cantidad de gramos), y que lo sienta como pertenecer a una asociación, no como comprar.

Frase del dueño del producto: «que cada persona agarre la calculadora y haga sus cuentas»: **el precio por gramo deja de estar visible** para el paciente.

## Objetivos

- Cuatro planes iniciales: **Bronce (10 g)**, **Plata (20 g)**, **Oro (30 g)** y **TheGreenGod (40 g)**; nombres, gramos y cuota editables por ONG.
- La cuota cubre los gramos del mes y **se paga por adelantado al contratar, cada mes**. La renovación **no es automática**: el paciente vuelve a elegir plan cada mes.
- Dentro del plan se **eligen genéticas libremente**; qué genéticas se pueden elegir es un **diferencial entre planes**.
- Presentación como **tarjetas de membresía interactivas** (componente Prestige «MembershipCard», con la marca de The Green God), una por plan.
- **Beneficios diferenciales** además de los gramos y **descuento escalado** (ver abajo).
- Textos en lenguaje de membresía (ver «Lenguaje»).

## No objetivos

- Cobro automático / suscripción recurrente con pasarela de pago.
- Acumular gramos no usados entre meses (no se acumulan).
- Mostrar o calcular «precio por gramo» al paciente en ningún lugar (catálogo, resumen, ticket, orden descargable).
- «Acompañamiento» o asesoramiento como beneficio de plan: la ONG ya lo ofrece a todos, sea o no socio (no se lista como diferencial).
- «Cambio de genética» como beneficio (se reemplaza por **acceso bonificado a eventos**).

## Anti-objetivos (sería un fracaso aunque funcione)

- Que el paciente vea un monto por gramo o un «% off sobre el gramo».
- Que se lea como tienda online (carrito, «comprar», «oferta», «promo»).
- Que Bronce se sienta como un plan «de segunda»: cada plan tiene que tener sentido para un tratamiento distinto.

## Restricciones

- Multi-tenant: nombres, gramos, cuotas, ahorros y beneficios se configuran **por ONG** (en `business_settings`, clave nueva); hay valores por defecto con los cuatro planes.
- El servidor recalcula todo (cuota, gramos, genéticas permitidas, descuento): el cliente nunca decide el monto.
- Marco legal: el copy y el «ahorro» entre planes son **propuestas a validar con el asesor legal de la ONG**; el diseño deja el texto en configuración para poder cambiarlo sin código.
- Migraciones SQL las aplica el usuario a mano en Supabase.
- Next.js 16 con cambios incompatibles: leer `node_modules/next/dist/docs/` antes de tocar rutas/acciones.

## Enfoques considerados

- **A. Suscripción real con cobro automático.** Más fiel a «suscripción», pero exige pasarela, renovaciones y estados de cobro. Proyecto aparte; descartado por ahora (el dueño pidió explícitamente que no sea automático).
- **B. Plan que se contrata cada mes en el portal (ELEGIDO).** El paciente elige plan → paga por adelantado → elige genéticas hasta completar sus gramos. Reusa el pedido, el comprobante de pago, el tablero de Pedidos y la entrega. Evolucionable a A.
- **C. Solo cambiar textos.** Sigue siendo compra libre por gramo; no cumple el objetivo.

## Diseño

### Planes (configuración por ONG)

`business_settings` clave `planes` → lista ordenada (rank 1..n):
`{ slug, nombre, gramos, cuota, tono, beneficios{...}, ahorro_texto? }`.
Por defecto: Bronce 10 g, Plata 20 g, Oro 30 g, TheGreenGod 40 g. La cuota la carga cada ONG (no hay valores por defecto en pesos: sin cuota el plan no se ofrece y Ajustes avisa).

### Beneficios diferenciales (por plan, configurables)

| Beneficio | Bronce | Plata | Oro | TheGreenGod |
|---|---|---|---|---|
| Genéticas disponibles | Base | Base + selección | Casi todas | **Todas, incl. ediciones limitadas** |
| Envío a domicilio | Con costo | Bonificado | Incluido | Incluido y prioritario |
| Prioridad de preparación y entrega | — | Estándar+ | Alta | Máxima |
| Turno de consulta prioritario | — | — | Sí | Sí |
| Acceso bonificado a eventos | — | Sí (1 por mes) | Sí | Sí, sin límite |

(La tabla es la **propuesta inicial**: cada ONG la ajusta en Ajustes.)
Gating de genéticas: cada genética tiene `desde_plan` (rank mínimo; vacío = todos). El catálogo del paciente solo muestra las de su plan o inferiores; las superiores se ven bloqueadas con «Disponible desde Oro» (invita a subir de plan, sin precio).

### Descuento escalado (dos ejes, siempre dentro de la cuota)

1. **Por plan:** la cuota por gramo implícita baja a medida que sube el plan. La ONG carga la cuota de cada plan; Ajustes muestra el «ahorro» implícito respecto de Bronce (referencia interna). En la tarjeta se puede mostrar como «Ahorrás X% vs. el plan Bronce» (texto configurable, apagable). **No** se muestra ningún precio por gramo.
2. **Por permanencia:** meses consecutivos con plan pagado (3, 6, 12) bajan la cuota del mes siguiente un porcentaje configurable (ej. 3 meses −3 %, 6 meses −5 %, 12 meses −8 %). Se calcula en el servidor a partir de los pedidos de plan con pago verificado en meses consecutivos; se muestra como «Tu cuota por permanencia».

### Flujo del paciente (portal → Dispensarme)

1. Bienvenida → **«Elegí tu plan»**: las tarjetas de membresía (grilla/carrusel en celular), cada una con tono propio, gramos, cuota mensual y beneficios.
2. Detalle del plan elegido → «Contratar este plan».
3. Catálogo **filtrado por plan**, sin precios; cada genética se suma en gramos hasta **completar exactamente los gramos del plan** (barra «12 de 20 g»). *(Decisión mía: el plan se arma completo; si quieren permitir menos, es un cambio de una condición.)*
4. Resumen → pregunta de entrega (retiro en sede o envío a domicilio, ya implementado). El envío muestra «bonificado / incluido / con costo» según el plan.
5. Pago por adelantado de la **cuota del plan** (alias/CBU y comprobante, como hoy). El retiro en sede conserva su flujo actual (coordinan el retiro).
6. Orden descargable y ticket: muestran plan, gramos por genética y **cuota**, nunca precio por gramo.

Pedidos extra en el mismo mes: se puede contratar otro plan (no se declara tope por paciente). *(Decisión mía, coherente con «no declaramos tope».)*

### Datos

- `patient_orders`: `plan_slug`, `plan_name`, `plan_gramos` (migración nueva). `total` pasa a ser la cuota del plan (con descuento por permanencia), no la suma de líneas.
- `patient_order_items`: `unit_price` queda en 0 para pedidos de plan (el precio por gramo no se usa).
- `strains`: `desde_plan` (int, nullable) para el gating; `price_per_gram` deja de ser requisito para publicar (queda como dato interno opcional).
- `MIN_ORDER_TOTAL` ($200.000) deja de aplicar a pedidos de plan.

### Tarjeta de membresía

El componente de Prestige UI (MIT) se copia a `src/components/ui/membership-card.tsx` y se adapta: tonos nuevos (bronce, plata, oro y grafito para TheGreenGod), logo y nombre de la ONG desde `useBrandIdentity`, textos en es-AR («Miembro», «Desde», «Plan»), el número de legajo como número de tarjeta, tipografías y colores `pub-*` de la plataforma, respeto por «reducir movimiento». Se usa también como «carnet» en la pantalla de inicio del paciente para su plan vigente. Depende solo de `motion`, que ya está instalado.

### Lenguaje (propuesta, a validar con el asesor legal)

Usar: «membresía», «plan», «cuota mensual», «aporte», «cobertura del mes», «acceso». Evitar: «precio por gramo», «comprar», «vender», «oferta», «promo», «descuento sobre el gramo».
Textos de relleno por plan (editables):
- **Bronce:** «Para empezar. Una cobertura mensual básica con acceso a las genéticas base de la asociación.»
- **Plata:** «Para sostener tu tratamiento. Más cobertura, más variedad y envío bonificado.»
- **Oro:** «Para tratamientos sostenidos. Acceso casi completo, prioridad en la preparación y envío incluido.»
- **TheGreenGod:** «La membresía completa. Todas las genéticas, incluidas las ediciones limitadas, y la máxima prioridad.»

### Entrega en 3 PRs

1. **Núcleo:** configuración de planes (+ migración), componente de tarjeta, selección de plan en el portal, pedido por cuota de plan (gramos exactos, sin precio por gramo), orden/ticket y panel de Pedidos mostrando el plan.
2. **Diferenciales:** gating de genéticas por plan (+ Catálogo admin con «desde plan»), beneficios en las tarjetas, envío según plan, pantalla de Ajustes para editar los planes.
3. **Permanencia:** descuento por meses consecutivos y su texto en el portal.

## Lo que queda para quien construye

- Esquema exacto de la configuración y su validación (zod), y migraciones.
- Detalle visual de las tarjetas en celular (carrusel o apiladas) y el tono de cada plan.
- Cómo mostrar el aviso de «falta la cuota del plan» en Ajustes y qué hacer con las genéticas sin `desde_plan`.
- Pruebas: cálculo de cuota y permanencia, validación de gramos y de genéticas permitidas en el servidor.
