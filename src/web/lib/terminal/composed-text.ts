export type TakeUnsent = (unsent: string, held: string) => boolean;

export class ComposedText {
  isDropping = false;
  private sent = "";
  private held = "";

  constructor(
    private readonly textarea: HTMLTextAreaElement,
    private readonly take: TakeUnsent,
  ) {
    textarea.addEventListener("compositionstart", () => this.start());
    textarea.addEventListener("input", (event) => this.offer(event as InputEvent));
    textarea.addEventListener("blur", () => (this.held = ""));
  }

  heldPartOf(typed: string): string {
    if (typed.startsWith("\x1b")) return "";
    const held = typed.startsWith(this.held) ? this.held : "";
    this.held = "";
    return held;
  }

  private start(): void {
    if (this.held === "") this.sent = this.textarea.value;
  }

  private offer(event: InputEvent): void {
    if (!event.isComposing) return;
    const unsent = this.textarea.value.slice(this.sent.length);
    if (this.take(unsent, this.held)) this.drop();
    else this.held = unsent;
  }

  private drop(): void {
    this.isDropping = true;
    this.textarea.blur();
    this.textarea.value = this.sent;
    this.textarea.focus({ preventScroll: true });
    this.isDropping = false;
  }
}
