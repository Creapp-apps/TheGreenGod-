/** «Nombre Apellido - Ficha de Socio»: nombre del PDF de la ficha (sin caracteres que los sistemas de archivos rechazan). */
export function fichaFileBase(nombre: string | undefined, apellido: string | undefined, fallback?: string | null): string {
  const clean = (s: string) =>
    s
      .replace(/[\u0000-\u001f\u007f/\\:*?"<>|]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  const who = clean([nombre, apellido].filter(Boolean).join(" ")) || clean(fallback ?? "");
  return `${who ? `${who.slice(0, 80).trim()} - ` : ""}Ficha de Socio`;
}

/** Content-Disposition con el nombre en UTF-8 (RFC 5987) y un respaldo ASCII para clientes viejos. */
export function fichaDisposition(kind: "attachment" | "inline", base: string): string {
  const ascii = base.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^\x20-\x7e]/g, "").replace(/["\\]/g, "");
  const star = encodeURIComponent(`${base}.pdf`).replace(/['()*]/g, (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`);
  return `${kind}; filename="${ascii}.pdf"; filename*=UTF-8''${star}`;
}
