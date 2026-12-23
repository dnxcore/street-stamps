import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  // Relative paths, so the built site also works under a sub-path such as GitHub Pages.
  base: "./",
  plugins: [react()],
  server: { fs: { allow: [".."] } },
  test: { environment: "jsdom", setupFiles: ["test/setup.ts"], testTimeout: 90_000, hookTimeout: 120_000 },
});
