# Marco legal REPROCANN: sello, avisos y dispensa sin selector — diseño

Fecha: 2026-12-18. Aprobado de palabra por el usuario en la conversación (borrador de textos a validar por el abogado).

## Intención
Mostrar en toda la web pública y el portal del paciente que la ONG opera bajo el programa REPROCANN y la Ley 27.350, y repetir con textos legales claros que el cannabis es de **uso exclusivamente medicinal, nunca recreativo**, destinado **solo a la persona registrada**, y que el aporte **sostiene el funcionamiento de la asociación civil, sin fines de lucro**.

## Objetivos
- Sello «ONG inscripta/aprobada en el programa REPROCANN» con los logos oficiales (REPROCANN y Ministerio de Salud) bien visible.
- Avisos en 5 niveles, desde un módulo único (`src/lib/legal/legal-copy.ts`).
- Dispensa: se quita el selector de cantidades. El paciente elige UNA genética y recibe SIEMPRE los gramos de su membresía; el servidor lo impone.
- Ticket animado y comprobante de la orden con avisos y logos.
## No objetivos
- No se tocan las dispensas del admin (`new-dispensation-dialog`), ni el tablero, ni migraciones.
- No se afirma aval o certificación del Ministerio: el texto dice «inscripta/aprobada en el programa REPROCANN», sujeto a confirmación del abogado.
## Anti-objetivo
Que el selector siga siendo posible llamando a la acción del servidor: la regla vive en el servidor, no solo en pantalla.

## Textos (módulo único; el abogado puede ajustarlos en un solo lugar)
1. SELLO: «ONG inscripta y aprobada en el programa REPROCANN · Ley 27.350 · Ministerio de Salud de la Nación» (+ «N.º de inscripción: X» si está cargado en Ajustes: `reprocann_registration`).
2. PIE: «Cannabis de uso exclusivamente medicinal y terapéutico, bajo indicación médica y dentro del marco de la Ley 27.350 y el programa REPROCANN. No está destinado, ni se admite, su uso recreativo.»
3. DISPENSA: «Destinado EXCLUSIVAMENTE a la persona registrada. Tu dispensa es la cantidad que corresponde a tu membresía, indicada para tu tratamiento. Es de uso personal y medicinal: no puede venderse, cederse ni entregarse a terceros, ni usarse con fines recreativos. Lo que se haga con ella es responsabilidad exclusiva de la persona registrada.»
4. APORTE: «Tu aporte sostiene el funcionamiento de la asociación civil. No es una venta ni persigue fines de lucro. Producto de uso exclusivamente medicinal.»
5. COMPROBANTE / ENCOMIENDA: «USO EXCLUSIVAMENTE MEDICINAL · DESTINADO ÚNICAMENTE A LA PERSONA REGISTRADA. Titular: {nombre} · DNI {dni}. Entrega personal. El uso, conservación y destino del producto son responsabilidad exclusiva de la persona registrada. Prohibida su venta, cesión o uso recreativo.» + nivel 4.
Ticket animado (líneas cortas): ver `ticketLegalLines`.

## Dónde
Pública: banda de sello antes del footer (el header es flotante) + pie (nivel 2) en el footer, y en el catálogo y /terminos. Portal: sello arriba y barra inferior (nivel 2) vía `paciente/layout.tsx`; login incluido. Dispensa: nivel 3 en las etapas con genética/resumen/envío, nivel 4 en resumen y pago. Ticket: logos+leyendas. PDF de la orden: encabezado oscuro con logos + nivel 5. Bot: nivel 2 en el saludo y en «¿Puedo comprar sin asociarme?». El pie legal va como `<AvisoLegal>` en el footer (el copy editable `footer.legal` no se toca: tiene tope de 360 caracteres).

## Approaches
A) Módulo central + componentes (elegido). B) Textos sueltos por pantalla (descartado: no se ajusta en un lugar). C) A + todo editable desde Ajustes (descartado: solo el N.º de inscripción, que ya existe, queda editable).

## Decisiones del implementador
- Los logos son blancos: se usan sobre fondo oscuro (web, portal). En papel claro (PDF) se usan versiones en tinta oscura (`*-oscuro.png`, mismo logo en gris oscuro) sobre una franja clara.
- Dispensa A: una sola genética. El servidor arma la cantidad (`plan.gramos`); el cliente solo manda `strainId`.
