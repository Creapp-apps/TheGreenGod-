# Planes y membresías configurables — diseño

Estado: pendiente de aprobación. Rama: `feat/planes-configurables` (sale de `feat/devolver-al-bot`).

## Intención
Hoy la ONG tiene 4 planes fijos (Bronce, Plata, Oro, TheGreenGod): solo se les edita nombre, gramos, cuota y beneficios, y no se puede crear ni borrar ninguno.
La ONG necesita cerrar sus cifras y su criterio de membresías sin pedirle cambios al equipo técnico. El **presidente** debe poder crear, editar, ordenar
y borrar todos los planes que quiera desde Ajustes, viendo en vivo cómo le queda la card al paciente.

## Qué se edita al crear una membresía (pedido del usuario)
1. **Genéticas** que incluye.
2. **Precio mensual** (la cuota).
3. **Dispensa mensual** (los gramos).
Además, para que la card se vea bien: nombre, color y beneficios.

## Metas
- «+ Crear plan», editar, reordenar y borrar planes, sin límite práctico (tope 12).
- Preview de la card del paciente, en vivo, dentro del editor de cada plan.
- Solo el presidente puede cambiarlos (ya es así: el permiso `ajustes` es solo del presidente; se deja cubierto por test).
- Qué genéticas ve cada socio sale de la lista de genéticas del plan que elige. Una genética puede estar en varios planes.
- Los 4 planes actuales arrancan con las genéticas que hoy les corresponden: nadie pierde acceso al estrenar el cambio.

## No metas
- No se toca el descuento por permanencia ni la forma de pedir (un plan por pedido, gramos exactos).
- No hay precio por gramo para el paciente, ni plan asignado al socio: se sigue eligiendo plan en cada pedido.
- No hay migración SQL. La columna `strains.desde_plan` queda en la base, sin usarse ni borrarse.
- El bot no lee los planes (preguntas de cuotas quedan como hoy).

## Antimetas
- Que una genética nueva quede visible en un plan sin que el presidente la tilde.
- Que crear, borrar o reordenar un plan cambie en silencio qué ve otro plan.
- Dos fuentes de verdad sobre quién accede a qué genética.

## Enfoques considerados
1. **Nivel por plan** (cada plan con número y las genéticas piden «desde el nivel N»): obliga a mantener números y se rompe al crear planes en el medio.
2. **Nivel = posición en la lista**: reordenar cambia el acceso en silencio.
3. **Cada plan lleva su lista de genéticas (elegido)**: es lo que pidió el usuario; no hay números ocultos y el acceso se lee directo del plan.
Decisión del usuario: una genética nueva del catálogo **no entra en ningún plan** hasta que se la agregue a mano.

## Diseño
**Datos** (clave `planes` de `business_settings`, sin migración). `Plan` pasa a: `slug` (id estable, generado al crear y nunca cambia al renombrar),
`nombre`, `gramos`, `cuota | null`, `tono`, `beneficios`, `geneticas: string[]` (ids de `strains`). El orden de la lista es el orden en que se muestran;
el campo `rank` desaparece. `DEFAULT_PLANS` solo se usa mientras la ONG nunca guardó planes.

**Compatibilidad.** Un plan guardado sin `geneticas` (anterior a este cambio) recibe sus genéticas con la regla vieja, calculada al leer:
las genéticas con `desde_plan` vacío o menor o igual al nivel que tenía ese plan (1 a 4 según su posición original: bronce, plata, oro, thegreengod).
En cuanto el presidente guarda, la lista queda escrita y la regla vieja deja de aplicarse.

**Acceso.** Una función pura única (`planIncluye(plan, strainId)`) decide si un plan incluye una genética. La usan el catálogo del paciente
(`catalogoPaciente`: la genética queda bloqueada si el plan elegido no la incluye, y se informa el primer plan que sí la incluye) y la validación
del pedido (`priceCartForPlan`, que reemplaza la comparación de `rank` por `planIncluye`). El servidor sigue siendo quien decide; la pantalla solo refleja.

**Guardado** (`guardarPlanes`, solo presidente). Valida: nombre 1–40 caracteres y único sin importar mayúsculas; gramos > 0, hasta 40, múltiplo de 0,5;
cuota vacía (no se ofrece) o > 0; un plan con cuota debe incluir al menos una genética; los ids de genéticas que ya no existan se descartan.
Reemplaza toda la lista (gana la última escritura; hay un solo presidente editando).

**Borrar un plan.** Siempre permitido, con confirmación. Los pedidos viejos conservan su copia (`plan_slug`, `plan_name`, `plan_gramos`),
así que el historial no se rompe. Si queda sin planes con cuota, el editor lo avisa: nadie podría pedir.

**Interfaz** (`/admin/ajustes/planes`). Lista de planes, cada uno en su tarjeta: campos de nombre, gramos por mes, cuota mensual, color y beneficios;
un selector de genéticas (lista con buscador, «Marcar todas / Quitar todas» y contador «12 de 30»); y a la derecha el **preview** de la card tal como la ve el
paciente. Para que no se desfasen, se extrae de `PlanPicker` un componente compartido (`PlanCardView`) que usan el portal y el preview. Botones: subir, bajar,
borrar y «+ Crear plan» (nace sin cuota y sin genéticas, no se ofrece hasta completarlo). En el formulario de cada genética, el selector «Disponible desde el plan»
se reemplaza por una lista de solo lectura «Incluida en: Oro, TheGreenGod» (o «Ningún plan todavía»).

## Qué queda al criterio de quien construye
Texto exacto de avisos y confirmaciones, forma de los controles de subir/bajar, diseño del selector de genéticas y cómo se ve el preview en celular.
Pruebas mínimas: lectura compatible con planes viejos, `planIncluye`, `priceCartForPlan`, validaciones y permiso de `guardarPlanes`.
