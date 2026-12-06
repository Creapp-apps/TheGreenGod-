-- 0056: hasta 3 fotos por genética. `images` = URLs públicas en orden de slot (1 = portada); `image_url` sigue siendo la portada
-- (images[1]) para el listado y el dispensario. Los archivos viven en strain-images/<ONG>/<id>.webp, <id>-2.webp y <id>-3.webp.
alter table public.strains
  add column images text[] not null default '{}' check (cardinality(images) <= 3);

update public.strains set images = array[image_url] where image_url is not null;
