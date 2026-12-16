-- Limpieza de estados que no cumplían ninguna función:
--   · leads.status «calificando» / «calificado»: el bot nunca los asigna (solo estaban en listas y filtros).
--   · members.status «en_alta»: ningún flujo lo escribe; el alta deja al socio «activo» (o «en_legajo» mientras arma el legajo).
--   · member_onboarding.step «reprocann_tramite»: ya no es una columna del tablero (0094 pasó las filas a revisión médica).
-- leads.classification se deja en la base (las funciones del panel de leads de 0016/0025/0030 la leen), pero la app ya no la usa.
-- Las funciones de cupo y cobro de 0058/0060 que nombran 'en_alta' quedan como están: sin filas en ese estado no cambian nada.

update public.leads set status = 'nuevo' where status in ('calificando', 'calificado');
alter table public.leads drop constraint if exists leads_status_check;
alter table public.leads add constraint leads_status_check check (status in ('nuevo', 'handoff', 'en_seguimiento', 'fuera', 'socio'));

update public.members set status = 'activo' where status = 'en_alta';
alter table public.members drop constraint if exists members_status_check;
alter table public.members add constraint members_status_check check (status in ('activo', 'inactivo', 'en_legajo'));

update public.member_onboarding set step = 'en_revision_medica', step_changed_at = now() where step = 'reprocann_tramite';
alter table public.member_onboarding drop constraint if exists member_onboarding_step_check;
alter table public.member_onboarding add constraint member_onboarding_step_check check (step in ('en_proceso', 'en_revision_medica', 'activa', 'descartada'));
