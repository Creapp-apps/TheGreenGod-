-- Tipo de miembro: «socio» (se asocia a la ONG) o «paciente» (paciente vinculado por código de vinculación).
-- Ambos son el mismo registro (members); la sección Socios muestra los socios y Pacientes, los pacientes.
alter table public.members
  add column if not exists member_type text not null default 'socio';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'members_member_type_check') then
    alter table public.members add constraint members_member_type_check check (member_type in ('socio', 'paciente'));
  end if;
end $$;

-- La columna «REPROCANN en trámite» del tablero se reemplaza por las zonas Socio y Paciente: esas tarjetas vuelven a «En revisión médica».
update public.member_onboarding set step = 'en_revision_medica', step_changed_at = now() where step = 'reprocann_tramite';
