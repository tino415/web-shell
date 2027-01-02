import type { RanLog } from "./ran-log";

const MAX_MESSAGES = 500;

export class EchoArea {
  text = $state("");
  messages = $state.raw<readonly string[]>([]);

  constructor(private readonly ranLog: RanLog) {}

  message(text: string): void {
    this.text = text;
    this.messages = [...this.messages, text].slice(-MAX_MESSAGES);
    this.ranLog.said(text);
  }

  say(text: string): void {
    this.text = text;
  }

  clear(): void {
    this.text = "";
  }
}
