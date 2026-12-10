-- 0066: el tablero de Incorporación pasa a seguir el estado real del paciente en 3 columnas:
--   en_proceso → en_revision_medica → reprocann_tramite   (cerradas: activa = ya es socio, descartada).
--   - Se reemplaza el circuito anterior (por_contactar / contactada / condiciones_aceptadas / alta_pagada).
--   - Ya no se abre una tarjeta sola por cada lead: la crea el equipo con «Enviar a incorporaciones» desde el chat.
--     Se elimina el trigger leads_open_onboarding_trg (la función queda, sin uso).
--   - Tarjetas existentes: las de por_contactar sin socio, sin responsable y sin notas eran automáticas y nadie las
--     trabajó: se borran (se vuelven a crear con el botón). El resto de los pasos viejos pasa a en_proceso.
--   - finance_register_member_payment sigue cerrando en 'activa' las tarjetas que encuentre en los pasos viejos; con
--     el esquema nuevo ya no hay, así que no hace nada.
-- Reversa: volver a crear el check con los 6 pasos viejos y el trigger de 0058.

begin;

drop trigger if exists leads_open_onboarding_trg on public.leads;

delete from public.member_onboarding
 where step = 'por_contactar' and member_id is null and assigned_to is null and (notes is null or notes = '');

alter table public.member_onboarding drop constraint if exists member_onboarding_step_check;

update public.member_onboarding
   set step = 'en_proceso', due_at = null
 where step in ('por_contactar', 'contactada', 'condiciones_aceptadas', 'alta_pagada');

alter table public.member_onboarding alter column step set default 'en_proceso';
alter table public.member_onboarding add constraint member_onboarding_step_check
  check (step in ('en_proceso', 'en_revision_medica', 'reprocann_tramite', 'activa', 'descartada'));

commit;
