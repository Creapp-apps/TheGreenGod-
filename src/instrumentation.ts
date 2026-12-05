// Corre una vez al iniciar el servidor (node_modules/next/dist/docs/01-app/02-guides/instrumentation.md).
// Solo en Node: el import es dinámico y condicionado a NEXT_RUNTIME, como indica la guía.
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { patchVaryHost } = await import("@/lib/tenant/vary-host");
    patchVaryHost();
  }
}
