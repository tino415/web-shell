export interface WorkerEvents {
  newVersionWaiting(): void;
  newVersionInControl(): void;
}

export type ActivateWaitingVersion = () => Promise<void>;
export type RegisterWorker = (events: WorkerEvents) => ActivateWaitingVersion;

export class AppUpdate {
  ready = $state(false);
  #activateWaitingVersion: ActivateWaitingVersion = async () => undefined;
  #newVersionInControl = false;
  #reloadRequested = false;

  constructor(private readonly reloadPage: () => void) {}

  watch(register: RegisterWorker): void {
    this.#activateWaitingVersion = register({
      newVersionWaiting: () => (this.ready = true),
      newVersionInControl: () => this.#takeOver(),
    });
  }

  async reload(): Promise<void> {
    if (this.#newVersionInControl) return this.reloadPage();
    this.#reloadRequested = true;
    await this.#activateWaitingVersion();
  }

  #takeOver(): void {
    this.#newVersionInControl = true;
    if (this.#reloadRequested) this.reloadPage();
    else this.ready = true;
  }
}
