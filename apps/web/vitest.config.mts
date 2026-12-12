import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Cutroom's own tests (upstream's bun tests are left to `bun test`).
export default defineConfig({
	resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
	test: { include: ["src/cutroom/**/*.test.ts"], environment: "node" },
});
