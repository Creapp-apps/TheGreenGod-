-- Imágenes de la landing editables desde el admin (Ajustes → Imágenes del sitio).
-- La configuración de cada slot (imagen, overlay, blur, foco, zoom) vive en
-- business_settings bajo la key 'landing_media' (se escribe solo con service_role).
-- Este bucket guarda las fotos que sube el admin; es público porque las ve el sitio.
insert into storage.buckets (id, name, public)
values ('landing-media', 'landing-media', true)
on conflict (id) do nothing;
