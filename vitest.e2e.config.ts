import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

// E2E contra `next start` real (MiONG Fase 3). Se corre con `pnpm e2e:f3` (scripts/e2e-f3.sh levanta y mata el servidor).
export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: {
    environment: "node",
    include: ["tests/e2e/**/*.e2e.ts"],
    globalSetup: ["tests/e2e/global-setup.ts"],
    testTimeout: 60000,
    hookTimeout: 120000,
    fileParallelism: false,
  },
});
