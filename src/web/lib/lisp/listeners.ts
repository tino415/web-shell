export class Listeners<Event> {
  private readonly listeners = new Set<(event: Event) => void>();

  get isEmpty(): boolean {
    return this.listeners.size === 0;
  }

  add(listener: (event: Event) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  emit(event: Event): void {
    for (const listener of [...this.listeners]) listener(event);
  }
}
