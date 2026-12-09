// Script que corre ANTES del primer pintado (inline en el HTML del servidor): si esta persona todavía no confirmó que es
// mayor de 18, marca <html data-age="1"> y el CSS muestra la barrera sobre todo el sitio. Así ningún cuadro de la web
// se ve antes de la confirmación. La confirmación vive en localStorage (30 días).
export const AGE_KEY = "tgg_age_ok";
export const AGE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const AGE_GATE_BOOT_SCRIPT = `(function(){var d=document.documentElement;try{var t=Number(localStorage.getItem("${AGE_KEY}"));if(t&&Date.now()-t<${AGE_TTL_MS})return}catch(e){}d.setAttribute("data-age","1")})()`;
