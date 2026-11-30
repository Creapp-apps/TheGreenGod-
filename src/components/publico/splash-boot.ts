// Script que corre ANTES del primer pintado (va inline en el HTML del servidor): decide si
// corresponde la splash (una vez por sesión, no con movimiento reducido) y lo marca en <html>.
// La capa ya viene en el HTML y se muestra por CSS, así el sitio nunca parpadea debajo.
export const SPLASH_BOOT_SCRIPT = `(function(){try{var d=document.documentElement;if(window.matchMedia("(prefers-reduced-motion: reduce)").matches)return;if(sessionStorage.getItem("tgg_splash_shown")==="1")return;sessionStorage.setItem("tgg_splash_shown","1");d.setAttribute("data-splash","1")}catch(e){}})()`;
