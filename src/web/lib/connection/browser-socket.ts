import { websocketPath } from "../../../shared/protocol";
import type { OpenSocket } from "./connection";

export const openBrowserSocket: OpenSocket = (url, events) => {
  const socket = new WebSocket(url);
  socket.onopen = () => events.open();
  socket.onmessage = (event) => {
    if (typeof event.data === "string") events.message(event.data);
  };
  socket.onclose = (event) => events.close(event.code);
  return {
    send: (data) => socket.send(data),
    close: () => {
      socket.onclose = null;
      socket.close();
    },
  };
};

export function websocketUrl(location: Location): string {
  const scheme = location.protocol === "https:" ? "wss:" : "ws:";
  return `${scheme}//${location.host}${websocketPath}`;
}
