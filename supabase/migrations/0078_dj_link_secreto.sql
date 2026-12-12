-- 0078: el enlace de firma y su código quedan guardados CIFRADOS (AES-256-GCM, misma clave de integraciones) para que el
-- equipo pueda volver a verlos mientras el enlace esté vigente. Se borran al firmarse, darse de baja, vencer o bloquearse.
-- Solo suma una columna: asociacion_borradores ya está concedida a tenant_service. Reversa: drop de la columna.
begin;

alter table public.asociacion_borradores
  add column if not exists link_secret text;

commit;
