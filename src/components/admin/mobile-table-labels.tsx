"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";

// En el celular las tablas se muestran como tarjetas (CSS en globals.css) y cada dato necesita su
// etiqueta. Se toma del encabezado de la misma columna y se escribe como data-label. Se repite
// cuando cambia el DOM (filtros, paginado, refrescos) sin tocar cada tabla del panel.
export function MobileTableLabels() {
  const pathname = usePathname();
  useEffect(() => {
    const label = (table: HTMLTableElement) => {
      const heads = Array.from(table.querySelectorAll<HTMLTableCellElement>("thead th"));
      if (heads.length === 0) return;
      table.querySelectorAll<HTMLTableRowElement>("tbody > tr").forEach((tr) => {
        Array.from(tr.children).forEach((cell, i) => {
          const text = heads[i]?.textContent?.trim() ?? "";
          if (cell.getAttribute("data-label") !== text) cell.setAttribute("data-label", text);
        });
      });
    };
    const run = () => document.querySelectorAll<HTMLTableElement>(".admin-theme main table").forEach(label);
    run();
    let raf = 0;
    const obs = new MutationObserver(() => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(run);
    });
    obs.observe(document.querySelector(".admin-theme main") ?? document.body, { childList: true, subtree: true });
    return () => {
      obs.disconnect();
      cancelAnimationFrame(raf);
    };
  }, [pathname]);
  return null;
}
