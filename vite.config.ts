import { svelte } from "@sveltejs/vite-plugin-svelte";
import { defineConfig } from "vite";

const serverOrigin = process.env.WEB_SHELL_ORIGIN ?? "http://127.0.0.1:7482";

export default defineConfig({
  root: "src/web",
  plugins: [svelte()],
  build: { outDir: "../../dist/web", emptyOutDir: true },
  server: {
    host: "0.0.0.0",
    port: 5192,
    strictPort: true,
    proxy: {
      "/api": serverOrigin,
      "/ws": { target: serverOrigin, ws: true },
    },
  },
});
