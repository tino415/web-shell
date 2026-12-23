import "@xterm/xterm/css/xterm.css";
import "./theme.css";
import "./app.css";
import { mount } from "svelte";
import App from "./App.svelte";

mount(App, {
  target: document.getElementById("app")!,
  props: { buildId: import.meta.env.VITE_BUILD_ID ?? "dev" },
});
