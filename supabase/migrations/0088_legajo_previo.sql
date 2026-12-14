-- 0088: legajo previo al alta (spec docs/superpowers/specs/2026-12-14-incorporacion-legajo-previo-design.md).
--
--   - members.status suma 'en_legajo': persona con legajo en armado que todavía no abonó el canon. No cuenta como socio:
--     quota_usage (0058) cuenta solo 'activo' y 'en_alta', así que queda fuera del cupo sin tocarla.
--   - member_onboarding.legajo_sent_at / legajo_confirmed_at: cuándo se le envió el legajo y cuándo lo confirmó la persona.
--
-- Solo suma. Los grants de tenant_service sobre member_onboarding son por tabla (0059): no hace falta migración extra.
-- Reversa: pasar a 'inactivo' o borrar los 'en_legajo', volver a poner el check de 0058 y
--   alter table public.member_onboarding drop column legajo_sent_at, drop column legajo_confirmed_at;

begin;

alter table public.members drop constraint members_status_check;
alter table public.members add constraint members_status_check check (status in ('activo', 'inactivo', 'en_alta', 'en_legajo'));

alter table public.member_onboarding add column legajo_sent_at timestamptz;
alter table public.member_onboarding add column legajo_confirmed_at timestamptz;

commit;
