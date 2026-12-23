import "@xterm/xterm/css/xterm.css";
import "./theme.css";
import "./app.css";
import { mount } from "svelte";
import App from "./App.svelte";
import { AppUpdate } from "./lib/app/app-update.svelte";
import { registerServiceWorker } from "./lib/app/service-worker";

const update = new AppUpdate(() => location.reload());
update.watch(registerServiceWorker);

mount(App, {
  target: document.getElementById("app")!,
  props: { buildId: import.meta.env.VITE_BUILD_ID ?? "dev", update },
});
