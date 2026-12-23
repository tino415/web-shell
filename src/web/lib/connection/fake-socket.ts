import type { ClientMessage, ServerMessage } from "../../../shared/protocol";
import type { OpenSocket, SocketEvents } from "./connection";

export class FakeSocket {
  readonly sent: ClientMessage[] = [];
  closedByClient = false;

  constructor(
    readonly url: string,
    private readonly events: SocketEvents,
  ) {}

  open(): void {
    this.events.open();
  }

  receive(message: ServerMessage): void {
    this.events.message(JSON.stringify(message));
  }

  closeFromServer(code = 1006): void {
    this.events.close(code);
  }

  lastSent(): ClientMessage {
    const message = this.sent.at(-1);
    if (!message) throw new Error("nothing was sent");
    return message;
  }
}

export class FakeSockets {
  readonly opened: FakeSocket[] = [];

  readonly openSocket: OpenSocket = (url, events) => {
    const socket = new FakeSocket(url, events);
    this.opened.push(socket);
    return {
      send: (data) => socket.sent.push(JSON.parse(data) as ClientMessage),
      close: () => {
        socket.closedByClient = true;
      },
    };
  };

  latest(): FakeSocket {
    const socket = this.opened.at(-1);
    if (!socket) throw new Error("no socket was opened");
    return socket;
  }
}
