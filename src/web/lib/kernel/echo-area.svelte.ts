const MAX_MESSAGES = 500;

export class EchoArea {
  text = $state("");
  messages = $state.raw<readonly string[]>([]);

  message(text: string): void {
    this.text = text;
    this.messages = [...this.messages, text].slice(-MAX_MESSAGES);
  }

  say(text: string): void {
    this.text = text;
  }

  clear(): void {
    this.text = "";
  }
}
