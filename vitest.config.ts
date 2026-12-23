import { svelte } from "@sveltejs/vite-plugin-svelte";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [svelte()],
  resolve: { conditions: ["browser"] },
  test: {
    testTimeout: 15000,
    projects: [
      {
        extends: true,
        test: {
          name: "node",
          environment: "node",
          include: ["src/shared/**/*.test.ts", "src/server/**/*.test.ts"],
        },
      },
      {
        extends: true,
        test: { name: "web", environment: "jsdom", include: ["src/web/**/*.test.ts"] },
      },
    ],
  },
});
