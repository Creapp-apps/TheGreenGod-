import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

// Pruebas contra la base real (Supabase local). Se corren con `pnpm test:db`.
export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: {
    environment: "node",
    include: ["supabase/tests/**/*.db.test.ts"],
    testTimeout: 30000,
    hookTimeout: 30000,
  },
});
