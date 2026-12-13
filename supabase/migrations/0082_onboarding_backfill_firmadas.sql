-- Solicitudes de asociación ya firmadas (web o enlace) que no llegaron a Incorporación: pasan a «En proceso».
-- Desde ahora entran solas al firmar; esto solo regulariza las anteriores. Idempotente: no duplica tarjetas existentes
-- (ni las de otra solicitud de la misma persona) y no toca a quien ya es socio.
insert into public.member_onboarding (tenant_id, lead_id, step, step_changed_at)
select l.tenant_id, l.id, 'en_proceso', now()
from public.leads l
where l.channel_source = 'asociacion'
  and l.dj_firmada_at is not null
  and l.converted_member_id is null
  and not exists (select 1 from public.member_onboarding o where o.lead_id = l.id)
  and not exists (
    select 1 from public.member_onboarding o
    join public.leads l2 on l2.id = o.lead_id
    where l2.contact_id = l.contact_id and l2.tenant_id = l.tenant_id and o.step in ('en_proceso', 'en_revision_medica', 'reprocann_tramite')
  )
  and not exists (select 1 from public.members m where m.contact_id = l.contact_id);
