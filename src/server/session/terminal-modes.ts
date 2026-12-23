type ScanState =
  "text" | "escape" | "escapeIntermediate" | "controlSequence" | "string" | "stringEscape";

const restoredPrivateModes = [47, 1047, 1049, 1, 1000, 1001, 1002, 1003, 1004, 1005, 1006, 2004];
const cursorVisibleMode = 25;
const longestParameters = 64;

const escape = 0x1b;
const bell = 0x07;
const cancel = 0x18;
const substitute = 0x1a;

export class TerminalModes {
  private state: ScanState = "text";
  private parameters = "";
  private parametersOverflowed = false;
  private highSurrogatePending = false;
  private readonly privateModes = new Set<number>();
  private cursorHidden = false;
  private applicationKeypad = false;

  get atBoundary(): boolean {
    return this.state === "text" && !this.highSurrogatePending;
  }

  feed(data: string): void {
    for (let index = 0; index < data.length; index++) this.step(data.charCodeAt(index));
  }

  feedPastBoundary(data: string, atLeast: number): number {
    let consumed = 0;
    while (consumed < data.length && (consumed < atLeast || !this.atBoundary)) {
      this.step(data.charCodeAt(consumed));
      consumed++;
    }
    return consumed;
  }

  restoringSequence(): string {
    const set = restoredPrivateModes.filter((mode) => this.privateModes.has(mode));
    return [
      set.length > 0 ? `\x1b[?${set.join(";")}h` : "",
      this.cursorHidden ? `\x1b[?${cursorVisibleMode}l` : "",
      this.applicationKeypad ? "\x1b=" : "",
    ].join("");
  }

  private step(code: number): void {
    if (this.state !== "text") this.highSurrogatePending = false;
    if (code === cancel || code === substitute) {
      this.state = "text";
      return;
    }
    switch (this.state) {
      case "text":
        return this.stepInText(code);
      case "escape":
        return this.stepInEscape(code);
      case "escapeIntermediate":
        if (code === escape) this.state = "escape";
        else if (code >= 0x30) this.state = "text";
        return;
      case "controlSequence":
        return this.stepInControlSequence(code);
      case "string":
        if (code === bell) this.state = "text";
        else if (code === escape) this.state = "stringEscape";
        return;
      case "stringEscape":
        if (code === 0x5c) {
          this.state = "text";
          return;
        }
        this.state = "escape";
        return this.stepInEscape(code);
    }
  }

  private stepInText(code: number): void {
    if (code === escape) {
      this.state = "escape";
      this.highSurrogatePending = false;
      return;
    }
    this.highSurrogatePending = code >= 0xd800 && code <= 0xdbff;
  }

  private stepInEscape(code: number): void {
    if (code < 0x20 || code === escape) return;
    if (code === 0x5b) return this.startControlSequence();
    if ([0x5d, 0x50, 0x58, 0x5e, 0x5f].includes(code)) {
      this.state = "string";
      return;
    }
    if (code < 0x30) {
      this.state = "escapeIntermediate";
      return;
    }
    this.state = "text";
    const final = String.fromCharCode(code);
    if (final === "=") this.applicationKeypad = true;
    if (final === ">") this.applicationKeypad = false;
    if (final === "c") this.resetAll();
  }

  private startControlSequence(): void {
    this.state = "controlSequence";
    this.parameters = "";
    this.parametersOverflowed = false;
  }

  private stepInControlSequence(code: number): void {
    if (code === escape) {
      this.state = "escape";
      return;
    }
    if (code < 0x20) return;
    if (code >= 0x40 && code <= 0x7e) {
      this.state = "text";
      if (!this.parametersOverflowed) this.finishControlSequence(String.fromCharCode(code));
      return;
    }
    if (this.parameters.length < longestParameters) this.parameters += String.fromCharCode(code);
    else this.parametersOverflowed = true;
  }

  private finishControlSequence(final: string): void {
    if (final !== "h" && final !== "l") return;
    const privateParameters = /^\?([0-9;]*)$/.exec(this.parameters)?.[1];
    if (privateParameters === undefined) return;
    const on = final === "h";
    for (const mode of privateParameters.split(";").map(Number)) {
      if (mode === cursorVisibleMode) this.cursorHidden = !on;
      else if (!restoredPrivateModes.includes(mode)) continue;
      else if (on) this.privateModes.add(mode);
      else this.privateModes.delete(mode);
    }
  }

  private resetAll(): void {
    this.privateModes.clear();
    this.cursorHidden = false;
    this.applicationKeypad = false;
  }
}
