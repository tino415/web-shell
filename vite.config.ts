import { svelte } from "@sveltejs/vite-plugin-svelte";
import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";

const serverOrigin = process.env.WEB_SHELL_ORIGIN ?? "http://127.0.0.1:7482";
const buildId = new Date().toISOString().slice(0, 16).replace(/[-:]/g, "").replace("T", "-");

export default defineConfig({
  root: "src/web",
  define: { "import.meta.env.VITE_BUILD_ID": JSON.stringify(buildId) },
  plugins: [
    svelte(),
    VitePWA({
      injectRegister: "script",
      registerType: "autoUpdate",
      includeAssets: ["icon.svg"],
      manifest: {
        name: "web-shell",
        short_name: "web-shell",
        description: "A shell for the phone",
        display: "standalone",
        start_url: "/",
        scope: "/",
        background_color: "#101216",
        theme_color: "#191c22",
        icons: [
          { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
          {
            src: "/icon-maskable-512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "maskable",
          },
          { src: "/icon.svg", sizes: "any", type: "image/svg+xml" },
        ],
      },
      workbox: {
        globPatterns: ["**/*.{js,css,html,svg,png,webmanifest,woff2}"],
        navigateFallback: "/index.html",
        navigateFallbackDenylist: [/^\/api\//, /^\/ws$/, /^\/demo\//],
        runtimeCaching: [],
        cleanupOutdatedCaches: true,
        skipWaiting: true,
        clientsClaim: true,
      },
    }),
  ],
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
